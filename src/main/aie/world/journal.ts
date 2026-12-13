import { isDeepStrictEqual as same } from 'node:util'
import { isMainThread } from 'node:worker_threads'
import { key, requireThat } from '../contract'
import { approval } from '../graph/publication'
import { worldDestination } from '../investment-storage'
import { identity } from '../knowledge-boundary'
import { captured, decode, encode, evidence, header, replay } from './history'
import type { AuthorResult, AuthorTurn, PassagePin } from './operation'
import { decimalOrigin } from './perspective'
import { maxBytes as journalByteLimit, openJournal } from './storage'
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
  const store = await openJournal(directory, destination)
  authorize()
  const { changes, pending } = decode(store.before, destination, config)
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
  function commit(bytes: Buffer) {
    // Reserve space for withdrawals even after a large save.
    if (edit?.op === 'save') {
      requireThat(bytes.length <= journalByteLimit - 16 * 512, 'unsupported')
    }
    return store.commit(bytes, verify, live)
  }
  verify()
  if (purpose === 'graph') {
    return { revisions: [], ...history.publication(turn, config) }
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
          pending.push({ requestId: edit.requestId, fingerprint })
          await commit(encode(destination, config, changes, pending))
        }
        const { routeId, object, selection } = evidence(destination, edit, trace)
        authorize()
        const reply = captured.parse(
          native.author(
            {
              ...base,
              ...config,
              action: 'capture',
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
      const bytes = encode(
        destination,
        config,
        changes,
        pending.filter((row) => row.requestId !== edit.requestId)
      )
      await commit(bytes)
      verify()
    }
    const saved = history.receipts.get(edit.requestId)
    requireThat(saved, 'unavailable')
    receipt = { requestId: edit.requestId, revisionId: saved.revisionId }
  }
  authorize()
  return {
    reviewHead: reviewHead(),
    revisions: Array.from(history.records.values(), ({ revision }) => revision).toReversed(),
    ...(receipt ? { receipt } : {})
  }
}
