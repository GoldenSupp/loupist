import { completedImport, journalManifest } from './transition'
import { checkedHistory } from './checkpoint'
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
import { decode, evidence, header, replay } from './history'
import type { AuthorResult, AuthorTurn, JournalOperation } from './operation'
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
  const manifest = journalManifest(journal, value, config)
  if (manifest && 'revisions' in manifest) {
    return manifest
  }
  await withLegacySnapshot(
    directory,
    destination,
    (bytes) => {
      if (manifest && !bytes) {
        return
      }
      const digest = createHash('sha256')
        .update(bytes ?? '')
        .digest('hex')
      if (manifest) {
        requireThat(manifest.digest === digest, 'conflict')
        return
      }
      const legacy = decode(bytes, destination, config)
      replay(destination, author, legacy.changes, scope.view)
      journal({ kind: 'import', source: bytes?.toString('utf8') ?? '', digest })
    },
    !!manifest
  )
  if (value.retrieval) {
    requireThat(purpose === 'graph' && scope.view === 'world' && !value.structured, 'denied')
    const page = worldPage.parse(journal({ kind: 'query', ...value.retrieval }))
    authorize()
    return { revisions: [], page }
  }
  const head = manifest ?? completedImport.parse(journal({ kind: 'manifest' }))
  const { generation, stamp } = head
  const { history, ids, origins, verify, extend, retain } = checkedHistory(
    turn,
    destination,
    head,
    journal
  )
  const reviewHead = () => key('world.review.head', destination, config, ids)
  const approvalInput = value.review === undefined ? undefined : review.parse(value.review)
  requireThat(
    !approvalInput || (scope.view === 'world' && edit?.op === 'save' && purpose === 'editor'),
    'denied'
  )

  if (purpose === 'graph') {
    retain()
    return { revisions: [], origins, ...history.publication(turn, config) }
  }
  if (value.structured) {
    requireThat(purpose === 'editor' && !edit && !approvalInput && scope.view === 'world', 'denied')
    const { input, review, requestId } = value.structured
    const operation = { kind: 'structured' as const, generation, input }
    const preview = importPreview.parse(journal(operation))
    if (review !== undefined) {
      requireThat(review === preview.review && preview.batch.figures.length > 0, 'stale')
      const changes = reviewedChanges(input, preview, author, destination, history, requestId)
      verify()
      if (!changes.every(({ edit }) => history.receipts.has(edit.requestId))) {
        requireThat(
          journal({ ...operation, approval: { review, changes } }) === generation + 1,
          'conflict'
        )
      }
      return {
        revisions: [],
        preview: { ...preview, revisionIds: changes.map(({ object }) => object.revision) }
      }
    }
    retain()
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
      if (edit.op === 'save' && edit.previousRevisionId) {
        // Text edits cannot carry a structured observation's measurement and source provenance.
        requireThat(!history.records.get(edit.previousRevisionId)?.importDigest, 'denied')
      }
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
          { op: 'read', runId: trace.runId },
          verify,
          live
        )
        verifyProposal(actor, snapshot, trace, edit, reviewHead())
        history.checkTrace(trace, edit)
      }
      const fingerprint = trace
        ? key('world.reviewed.intent', destination, edit, trace)
        : key('world.intent', destination, edit)
      let capture
      if (edit.op === 'save') {
        const { object, selection } = evidence(destination, edit, trace)
        capture = { restricted: value.restricted === true, object, selection }
      }
      const change = {
        author,
        recordedAt: new Date().toISOString(),
        edit,
        ...(edit.op === 'save' && edit.lens ? { provenance: decimalOrigin } : {}),
        ...(trace ? { trace } : {})
      }
      const next = completedImport.parse(
        journal({
          kind: 'commit',
          restricted: value.restricted === true,
          generation,
          stamp,
          change,
          fingerprint,
          capture
        })
      )
      requireThat(
        next.generation === generation + 1 &&
          next.seq === head.seq + 1 &&
          next.digest === head.digest,
        'conflict'
      )
      extend(next)
    }
    const saved = history.receipts.get(edit.requestId)
    requireThat(saved, 'unavailable')
    receipt = { requestId: edit.requestId, revisionId: saved.revisionId }
  }
  authorize()
  retain()
  return {
    origins,
    reviewHead: reviewHead(),
    revisions: Array.from(history.records.values(), ({ revision }) => revision).toReversed(),
    ...(receipt ? { receipt } : {})
  }
}
