import { isDeepStrictEqual as same } from 'node:util'
import type { BrowserWindow } from 'electron'
import type { WorldRevision } from '../../../shared/world-editor'
import { key, requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'
import { runDesktopKnowledge } from '../../loupist/lifetime'
import { freeze } from '../graph/publication'
import type { KnowledgeSession, Scope } from '../knowledge-operations'
import type { AuthorCommand } from './operation'
import { confirmWorld } from './consent'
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

export async function authorized(context: WorldContext, input: AuthorCommand, signal: AbortSignal) {
  const { identity, scope, profileId, client, check } = context
  if (input.purpose === 'graph' && input.retrieval) {
    signal = AbortSignal.any([signal, visibility[scope.view].signal, configuration.signal])
  }
  const value = freeze(structuredClone(input))
  const writing =
    value.purpose === 'editor' && (!!value.initialize || !!value.edit || !!value.structured?.review)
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
      canWrite: (actor) => writing && current() && same(actor, identity),
      canUse: () => false,
      canRepair: () => false,
      canRetain: () => false,
      authorize: () => false
    }
  }
  const bound = client.bind(() => (current() ? session : undefined), signal)
  const answer = await bound.author(value)
  requireThat(current(), 'denied')
  if (writing && (answer.receipt || answer.preview)) {
    for (const listener of committed) {
      listener(scope)
    }
  }
  return answer
}

export async function initializeWorld(context: WorldContext, assertFocused: () => void) {
  await runDesktopKnowledge(() =>
    authorized(
      {
        ...context,
        check() {
          context.check()
          assertFocused()
        }
      },
      { purpose: 'editor', scope: context.scope, initialize: true },
      context.signal
    )
  )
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
  window: BrowserWindow,
  revisionsBefore: WorldRevision[],
  edit?: AuthorCommand['edit'],
  review?: Review,
  recheck?: (context: WorldContext, trace: Trace) => Promise<void>,
  restricted = false
) {
  return runDesktopKnowledge(async () => {
    context.check()
    const retry = review && !review.trace
    if (review?.trace) {
      requireThat(recheck, 'denied')
      await recheck(context, review.trace)
    }
    if (
      edit &&
      !retry &&
      !(await confirmWorld(window, context, edit, revisionsBefore, review?.trace))
    ) {
      return undefined
    }
    context.check()
    if (review?.trace) {
      requireThat(recheck, 'denied')
      await recheck(context, review.trace)
    }
    const affectsView = edit && !retry && (edit.op === 'remove' || edit.available)
    if (affectsView) {
      withdraw(context.scope.view)
    }
    try {
      const signal = AbortSignal.any([context.signal, configuration.signal])
      const { revisions, receipt, reviewHead } = await authorized(
        context,
        {
          scope: context.scope,
          purpose: 'editor',
          ...(edit ? { edit, restricted } : {}),
          ...(review ? { review } : {})
        },
        signal
      )
      requireThat(
        !edit ||
          (receipt?.requestId === edit.requestId &&
            (edit.op === 'save' || receipt.revisionId === edit.revisionId)),
        'unavailable'
      )
      requireThat(reviewHead, 'unavailable')
      return { revisions, receipt, reviewHead }
    } finally {
      // A concurrent read may have started after consent and before storage settled.
      if (affectsView) {
        withdraw(context.scope.view)
      }
    }
  })
}
