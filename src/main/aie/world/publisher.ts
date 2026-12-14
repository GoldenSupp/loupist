import { isDeepStrictEqual as same } from 'node:util'
import type { BrowserWindow } from 'electron'
import type { WorldRevision } from '../../../shared/world-editor'
import { key, requireThat } from '../contract'
import { connectReviewedGraphs, type WorldContext } from '../desktop-knowledge-graph'
import { desktopKnowledgeSignal, runDesktopKnowledge } from '../../loupist/lifetime'
import { createPublicationJournal, freeze, type Reviewed } from '../graph/publication'
import type { GraphAuthority } from '../graph/reader'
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
  const writing = value.purpose === 'editor' && (!!value.edit || !!value.structured?.review)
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

async function resolve(context: WorldContext): Promise<GraphAuthority | undefined> {
  const { scope, profileId, identity, check } = context
  const signal = AbortSignal.any([
    context.signal,
    visibility[scope.view].signal,
    configuration.signal
  ])
  const { publication, verified } = await runDesktopKnowledge(() =>
    authorized(context, { scope, purpose: 'graph' }, signal)
  )
  if (!publication || !verified) {
    return
  }
  const { scopeEpoch, configRevision, sequence } = verified
  const head = freeze({
    identity,
    scopeEpoch,
    configRevision,
    publication: sequence,
    authority: sequence
  })
  const expected = freeze(publication)
  function current() {
    signal.throwIfAborted()
    check()
    return {
      profileId,
      scope,
      head,
      ...(expected.lens
        ? { lens: expected.lens.input.head, lensGeneration: expected.lens.generation }
        : {}),
      enrolled: true,
      canRead: true,
      canResolve: true
    }
  }
  function allows(candidate: Reviewed) {
    const grant = current()
    return (
      same(grant.scope, candidate.scope) &&
      profileId === candidate.profileId &&
      same(candidate.head, grant.head) &&
      same(candidate, expected) &&
      (scope.view === 'lens' ? !!candidate.lens : !candidate.lens) &&
      candidate.query.seeds.length > 0 &&
      candidate.citations.every(
        ({ value }) =>
          !value || value.evidence.kind === (scope.view === 'lens' ? 'userDecimal' : 'passage')
      ) &&
      [...candidate.nodes, ...candidate.edges].every(
        ({ value }) => !value || value.author === identity.principal.viewerId
      )
    )
  }
  const journal = createPublicationJournal(allows)
  journal.publish(expected)
  signal.throwIfAborted()
  signal.addEventListener('abort', journal.withdraw, { once: true })
  return { signal, publication: journal.current, current, allows }
}

export function installWorldPublisher() {
  connectReviewedGraphs({ signal: desktopKnowledgeSignal, resolve })
}
