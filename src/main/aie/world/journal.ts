import { journalManifest } from './transition'
import { worldPage } from '../../../shared/loupist/world-query'
import { importPreview } from '../../../shared/loupist/import'
import { reviewedChanges } from './structured'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { isMainThread } from 'node:worker_threads'
import { key, requireThat } from '../contract'
import { approval } from '../graph/publication'
import { worldDestination } from '../investment-storage'
import { identity } from '../knowledge-boundary'
import {
  captured,
  decode,
  journalPage,
  evidence,
  header,
  replay,
  type Change,
  type Reservation
} from './history'
import type { AuthorResult, AuthorTurn, PassagePin, JournalOperation } from './operation'
import { decimalOrigin } from './perspective'
import { withLegacySnapshot } from './storage'
import { review, verifyProposal } from './proposal'
import { processingTurn } from '../processing/settings'
import { editSchema } from './validation'

export async function execute(turn: AuthorTurn): Promise<AuthorResult> {
  const { directory, profileId, value, native, revoked } = turn
  const actor = identity.parse(turn.identity)
  const scope = approval.shape.scope.parse(value.scope)
  const { purpose } = value
  const edit = value.edit === undefined ? undefined : editSchema.parse(value.edit)
  if (edit?.op === 'save' && edit.previousRevisionId === undefined) {
    delete edit.previousRevisionId
  }
  const author = actor.principal.viewerId
  const base = { op: 'author' as const, version: 1 as const, identity: actor }
  const live = () => requireThat(Atomics.load(revoked, 0) === 0, 'denied')
  function authorize() {
    live()
    requireThat(turn.allowed() === true, 'denied')
    live()
  }
  requireThat(
    !isMainThread &&
      typeof profileId === 'string' &&
      profileId.length > 0 &&
      (edit?.op !== 'save' || (scope.view === 'lens') === !!edit.lens) &&
      scope.viewer === JSON.stringify([profileId, null, null, null]) &&
      actor.actor === 'user' &&
      /^[a-f0-9]{64}$/.test(author) &&
      (purpose === 'editor' ||
        (purpose === 'graph' && !edit) ||
        (purpose === 'processing' && scope.view === 'world' && !edit)) &&
      revoked.buffer instanceof SharedArrayBuffer &&
      revoked.byteOffset === 0 &&
      revoked.byteLength === 4,
    'denied'
  )
  const project = actor.ownerKind === 'project'
  requireThat(
    (scope.kind === 'project') === project &&
      scope.owner ===
        (project
          ? JSON.stringify(['project', actor.principal.projectId])
          : actor.principal.projectId) &&
      scope.workspace === actor.principal.workspaceId &&
      scope.sessionId === actor.sessionId &&
      actor.storeWorkspaceId === key('knowledge.workspace', scope.workspace, scope.instance),
    'denied'
  )
  authorize()
  const config = header.parse(native.author({ ...base, action: 'inspect' }, revoked))
  if (value.purpose === 'processing') {
    const verify = () => {
      authorize()
      requireThat(
        same(header.parse(native.author({ ...base, action: 'inspect' }, revoked)), config),
        'stale'
      )
    }
    const processing = await processingTurn(
      directory,
      profileId,
      actor,
      config,
      value.command,
      verify,
      live
    )
    return { revisions: [], processing }
  }
  const destination = worldDestination(actor.principal.hostId, profileId, author, scope)
  const journal = (operation: JournalOperation) => {
    authorize()
    const result = native.author(
      {
        ...base,
        ...config,
        action: 'journal',
        request: { destination, view: scope.view, operation }
      },
      revoked
    )
    live()
    return result
  }
  const changes: Change[] = []
  const origins: Record<string, string[]> = {}
  let pending: Reservation[] = []
  let generation: number | undefined
  const sourceDigest = journalManifest(journal, value, config)
  if (sourceDigest && typeof sourceDigest === 'object') {
    return sourceDigest
  }
  await withLegacySnapshot(directory, destination, (bytes) => {
    const digest = createHash('sha256')
      .update(bytes ?? '')
      .digest('hex')
    if (sourceDigest !== null) {
      requireThat(sourceDigest === digest, 'conflict')
      return
    }
    const legacy = decode(bytes, destination, config)
    replay(destination, author, legacy.changes, scope.view)
    journal({ kind: 'import', source: bytes?.toString('utf8') ?? '', digest })
  })
  if (value.retrieval) {
    requireThat(purpose === 'graph' && scope.view === 'world' && !value.structured, 'denied')
    const page = worldPage.parse(journal({ kind: 'query', ...value.retrieval }))
    authorize()
    return { revisions: [], page }
  }
  let page = journalPage.parse(journal({ kind: 'page', after: 0 }))
  requireThat(page, 'unavailable')
  generation = page.generation
  pending = page.pending
  for (;;) {
    requireThat(
      page && page.generation === generation && page.origins.length === page.changes.length,
      'conflict'
    )
    for (const [index, change] of page.changes.entries()) {
      if (change.pin) {
        origins[change.pin.object.revision] = page.origins[index]
      }
      changes.push(change)
    }
    if (changes.length === page.seq) {
      break
    }
    requireThat(page.changes.length && changes.length < page.seq, 'invalid')
    page = journalPage.parse(journal({ kind: 'page', after: changes.length, generation }))
  }
  const history = replay(destination, author, changes, scope.view)
  const reviewHead = () =>
    key(
      'world.review.head',
      destination,
      config,
      changes.map(({ edit, pin }) => pin?.object.revision ?? edit.requestId)
    )
  const approvalInput = value.review === undefined ? undefined : review.parse(value.review)
  requireThat(
    !approvalInput || (scope.view === 'world' && edit?.op === 'save' && purpose === 'editor'),
    'denied'
  )

  function verify() {
    authorize()
    requireThat(
      same(header.parse(native.author({ ...base, action: 'inspect' }, revoked)), config),
      'stale'
    )
    const pins = Array.from(history.records.values())
      .filter(({ revision }) => purpose === 'editor' || revision.available)
      .map(({ pin }) => pin)
    for (let i = 0; i < pins.length; i += 16) {
      authorize()
      const response = native.author(
        { ...base, ...config, action: 'verify', pins: pins.slice(i, i + 16) },
        revoked
      )
      requireThat(same(header.parse(response), config), 'stale')
    }
    authorize()
  }
  function commit(operation: JournalOperation) {
    verify()
    const next = journal(operation)
    requireThat(
      typeof next === 'number' && generation !== undefined && next === generation + 1,
      'conflict'
    )
    generation = next
  }
  verify()
  if (purpose === 'graph') {
    return { revisions: [], origins, ...history.publication(turn, config) }
  }
  if (value.structured) {
    requireThat(purpose === 'editor' && !edit && !approvalInput && scope.view === 'world', 'denied')
    const { input, review } = value.structured
    const operation = { kind: 'structured' as const, generation, input }
    const preview = importPreview.parse(journal(operation))
    if (review !== undefined) {
      requireThat(review === preview.review && preview.batch.figures.length > 0, 'stale')
      const changes = reviewedChanges(input, preview, author, destination, history)
      commit({ ...operation, approval: { review, changes } })
    }
    return { revisions: [], preview }
  }
  let receipt: AuthorResult['receipt']
  if (edit) {
    const previous = history.receipts.get(edit.requestId)
    if (previous) {
      requireThat(
        same(previous.edit, edit) && previous.proposalId === approvalInput?.proposalId,
        'conflict'
      )
    } else {
      history.check(edit)
      const trace = approvalInput?.trace
      if (approvalInput) {
        requireThat(
          trace && trace.proposalId === approvalInput.proposalId && edit.op === 'save',
          'denied'
        )
        const snapshot = await processingTurn(
          directory,
          profileId,
          actor,
          config,
          { op: 'read' },
          verify,
          live
        )
        verifyProposal(actor, snapshot, trace, edit, reviewHead())
      }
      const held = pending.find((row) => row.requestId === edit.requestId)
      const fingerprint = trace
        ? key('world.reviewed.intent', destination, edit, trace)
        : key('world.intent', destination, edit)
      requireThat(!held || held.fingerprint === fingerprint, 'conflict')
      let pin: PassagePin | undefined
      if (edit.op === 'save') {
        if (!held) {
          requireThat(pending.length < 64, 'unsupported')
          commit({ kind: 'reserve', generation, requestId: edit.requestId, fingerprint })
        }
        const { routeId, object, selection } = evidence(destination, edit, trace)
        authorize()
        const reply = captured.parse(
          native.author(
            {
              ...base,
              ...config,
              action: 'capture',
              restricted: value.restricted === true,
              routeId,
              object,
              source: edit.source,
              selection
            },
            revoked
          )
        )
        requireThat(
          reply.scopeEpoch === config.scopeEpoch && reply.configRevision === config.configRevision,
          'stale'
        )
        pin = reply.pin
      }
      const change = {
        author,
        recordedAt: new Date().toISOString(),
        edit,
        ...(pin ? { pin } : {}),
        ...(edit.op === 'save' && edit.lens ? { provenance: decimalOrigin } : {}),
        ...(trace ? { trace } : {})
      }
      history.apply(change, changes.length + 1)
      changes.push(change)
      commit({ kind: 'append', generation, change, fingerprint })
      verify()
    }
    const saved = history.receipts.get(edit.requestId)
    requireThat(saved, 'unavailable')
    receipt = { requestId: edit.requestId, revisionId: saved.revisionId }
  }
  authorize()
  return {
    origins,
    reviewHead: reviewHead(),
    revisions: Array.from(history.records.values(), ({ revision }) => revision).toReversed(),
    ...(receipt ? { receipt } : {})
  }
}
