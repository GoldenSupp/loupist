import { isDeepStrictEqual as same } from 'node:util'
import type { WorldEdit } from '../../../shared/world-editor'
import { key, requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'
import { runDesktopKnowledge } from '../lifetime'
import { freeze } from '../graph/publication'
import type { KnowledgeSession, Scope } from '../knowledge-operations'
import type { AuthorCommand, AuthorResult } from './operation'
import type { Review, Trace } from './proposal'

const visibility = { world: new AbortController(), lens: new AbortController() }
let configuration = new AbortController()
const committed = new Set<(scope: WorldContext['scope']) => void>()

export function onKnowledgeCommit(listener: (scope: WorldContext['scope']) => void) {
  committed.add(listener)
  return () => committed.delete(listener)
}

function withdraw(view: 'world' | 'lens') {
  const previous = visibility[view]
  visibility[view] = new AbortController()
  previous.abort()
}

export function configurationLifetime() {
  return configuration.signal
}

export function worldReadLifetime(signal: AbortSignal) {
  return AbortSignal.any([signal, visibility.world.signal, configuration.signal])
}

export function invalidateWorldConfiguration(heads: Set<string>) {
  return (scope: Scope, revision: number) => {
    if (revision > 0) {
      heads.add(key('knowledge.configured', scope))
    }
    const previous = configuration
    configuration = new AbortController()
    withdraw('world')
    withdraw('lens')
    previous.abort()
  }
}

export async function authorized(
  context: WorldContext,
  input: AuthorCommand,
  signal: AbortSignal,
  options?: { passive: true }
) {
  const { identity, scope, profileId, client, check } = context
  if (input.purpose === 'graph' && input.retrieval) {
    signal = AbortSignal.any([signal, visibility[scope.view].signal, configuration.signal])
  }
  const value = freeze(structuredClone(input))
  const writing =
    value.purpose === 'editor' &&
    (!!value.transition || !!value.initialize || !!value.edit || !!value.structured?.review)
  const current = () => {
    signal.throwIfAborted()
    check()
    return same(scope, value.scope) && identity.actor === 'user'
  }
  requireThat(current(), 'denied')
  const session: KnowledgeSession = {
    identity,
    profileId,
    signal,
    author: (proposed) => current() && same(proposed, value),
    permissions: {
      canRead: (actor) => current() && same(actor, identity),
      canWrite: (actor) => writing && current() && same(actor, identity)
    }
  }
  const bound = client.bind(() => (current() ? session : undefined), signal)
  let answer: AuthorResult
  try {
    answer = await bound.author(value)
  } catch (error) {
    if (
      options?.passive ||
      !(error instanceof Error) ||
      error.message !== 'setup-required' ||
      scope.kind !== 'project' ||
      value.purpose === 'processing' ||
      value.initialize ||
      value.transition
    ) {
      throw error
    }
    requireThat(current(), 'denied')
    const world = { ...scope, view: 'world' as const }
    try {
      await authorized(
        { ...context, scope: world },
        { scope: world, purpose: 'editor', initialize: true },
        signal
      )
    } catch (setup) {
      // A concurrent first use can win creation. Never auto-restore prior permissions.
      if (!(setup instanceof Error) || setup.message !== 'conflict') {
        throw setup
      }
    }
    requireThat(current(), 'denied')
    answer = await bound.author(value)
  }
  requireThat(current(), 'denied')
  if (
    writing &&
    (answer.receipt || answer.preview || value.initialize || typeof value.transition === 'object')
  ) {
    for (const listener of committed) {
      listener(scope)
    }
  }
  return answer
}

export type HistorySummary = Pick<
  NonNullable<AuthorResult['transition']>,
  'seq' | 'configRevision' | 'scopeEpoch'
> & {
  view: WorldContext['scope']['view']
}

export async function initializeWorld(
  context: WorldContext,
  assertFocused: () => void,
  confirm?: (detail: HistorySummary[]) => Promise<boolean>
) {
  const checked = {
    ...context,
    check() {
      context.check()
      assertFocused()
    }
  }
  await runDesktopKnowledge(async () => {
    try {
      await authorized(
        checked,
        { purpose: 'editor', scope: context.scope, initialize: true },
        context.signal
      )
      return
    } catch (error) {
      if (!confirm || !(error instanceof Error) || error.message !== 'conflict') {
        throw error
      }
    }
    const pending: { target: WorldContext; transition: NonNullable<AuthorResult['transition']> }[] =
      []
    for (const view of ['lens', 'world'] as const) {
      const scope = { ...context.scope, view }
      const target = { ...checked, scope }
      const { transition } = await authorized(
        target,
        { purpose: 'editor', scope, transition: 'inspect' },
        context.signal
      )
      if (transition) {
        pending.push({ target, transition })
      }
    }
    requireThat(pending.length, 'conflict')
    const detail = pending.map(({ target, transition: { seq, configRevision, scopeEpoch } }) => ({
      view: target.scope.view,
      seq,
      configRevision,
      scopeEpoch
    }))
    if (!(await confirm(detail))) {
      return
    }
    for (const { target, transition } of pending) {
      await authorized(
        target,
        { purpose: 'editor', scope: target.scope, transition: { review: transition.review } },
        context.signal
      )
    }
  })
}

export async function importWorld(
  context: WorldContext,
  structured: NonNullable<Extract<AuthorCommand, { purpose: 'editor' | 'graph' }>['structured']>
) {
  return runDesktopKnowledge(async () => {
    if (structured.review) {
      withdraw('world')
    }
    try {
      const answer = await authorized(
        context,
        { scope: context.scope, purpose: 'editor', structured },
        context.signal
      )
      requireThat(answer.preview, 'unavailable')
      return answer.preview
    } finally {
      if (structured.review) {
        withdraw('world')
      }
    }
  })
}

export async function inspectWorld(context: WorldContext) {
  const { reviewHead } = await authorized(
    context,
    { scope: context.scope, purpose: 'editor' },
    context.signal
  )
  requireThat(reviewHead, 'unavailable')
  return reviewHead
}

export function editWorld(
  context: WorldContext,
  edit: WorldEdit,
  restricted: boolean,
  review?: Review,
  recheck?: (context: WorldContext, trace: Trace) => Promise<void>
) {
  return runDesktopKnowledge(async () => {
    context.check()
    if (review?.trace) {
      requireThat(recheck, 'denied')
      await recheck(context, review.trace)
    }
    const affectsView = edit.op === 'remove' || edit.available
    if (affectsView) {
      withdraw(context.scope.view)
    }
    try {
      const signal = AbortSignal.any([context.signal, configuration.signal])
      const { receipt } = await authorized(
        context,
        {
          scope: context.scope,
          purpose: 'editor',
          edit,
          restricted,
          ...(review ? { review } : {})
        },
        signal
      )
      requireThat(
        receipt?.requestId === edit.requestId &&
          (edit.op === 'save' || receipt.revisionId === edit.revisionId),
        'unavailable'
      )
      return receipt
    } finally {
      if (affectsView) {
        withdraw(context.scope.view)
      }
    }
  })
}
