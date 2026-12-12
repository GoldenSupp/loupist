import { isMainThread } from 'node:worker_threads'
import { id as nativeId } from '../../shared/rpc-contract/aie-execution-params'
import { requireThat } from './contract'
import { identity, KnowledgeFailure, type Identity } from './knowledge-boundary'
import { createKnowledgeHost } from './knowledge-host'
import { openKnowledgeNative } from './knowledge-native'
import { provisionKnowledgeScope } from './knowledge-provision'
import { watchRecovery } from './knowledge-recovery'
import { readWorld } from './graph/world'
import { authorTurn } from './knowledge-author-worker'
import { parseKnowledgeRecord } from './knowledge-resolution'
import type {
  Answer,
  KnowledgeRequest,
  KnowledgeResult,
  Begin,
  Permission,
  PolicyRequest,
  Prompt,
  Provision,
  ReviewRetired
} from './knowledge-operations'
import type { Receipts } from './receipts'

type Review = {
  ticket: string
  begin: Begin
  base: number
  display: () => Prompt
  requestId?: string
  answer: PromiseWithResolvers<Answer>
  result: ReturnType<ReturnType<typeof createKnowledgeHost>['requestDecision']>
  timeout: NodeJS.Timeout
}

function sameScope(a: Identity, b: Identity) {
  return (
    a.ownerKind === b.ownerKind &&
    a.principal.hostId === b.principal.hostId &&
    a.principal.projectId === b.principal.projectId
  )
}

export function createKnowledgeWorker(
  receipts: Receipts,
  directory: string,
  provision: Provision,
  storePath: () => Promise<string>,
  send: (request: PolicyRequest | ReviewRetired) => void
) {
  requireThat(!isMainThread && provision.profileId, 'unavailable')
  const { profileId, addonPath, addonSha256 } = provision
  let closed = false
  let owner: Awaited<ReturnType<typeof openKnowledgeNative>> | undefined
  let active: { id: number; begin: Begin } | undefined
  let review: Review | undefined

  function current() {
    if (closed || !active || Atomics.load(active.begin.revoked, 0) !== 0) {
      throw new KnowledgeFailure('denied')
    }
    return active.begin.identity
  }

  // Only the storage worker waits, outside SQL transactions. No callbacks cross the port.
  function allowed(permission: Permission) {
    current()
    if (!active) {
      return false
    }
    const verdict = new Int32Array(new SharedArrayBuffer(4))
    send({ id: active.id, permission, verdict })
    if (Atomics.wait(verdict, 0, 0, 2000) === 'timed-out') {
      throw new KnowledgeFailure('unavailable')
    }
    current()
    return Atomics.load(verdict, 0) === 1
  }

  async function provisionScope(begin: Begin) {
    const { operation } = begin
    if (operation.kind !== 'remember' || provision.desktopSetup !== true) {
      return
    }
    requireThat(!review, 'unavailable')
    const record = parseKnowledgeRecord(current(), ...operation.args)
    function authorized() {
      try {
        return (
          active?.begin === begin &&
          allowed({ kind: 'read' }) &&
          allowed({ kind: 'retain', record }) &&
          allowed({
            kind: 'use',
            request: { ...record, operation: 'remember', current: record.creator }
          }) &&
          allowed({ kind: 'write' })
        )
      } catch {
        return false
      }
    }
    requireThat(authorized(), 'denied')
    owner?.close()
    owner = undefined
    const live = () => !closed && active?.begin === begin && Atomics.load(begin.revoked, 0) === 0
    await provisionKnowledgeScope(directory, record.creator, authorized, provision, live)
    requireThat(authorized(), 'denied')
  }

  async function prepare(begin: Begin) {
    requireThat(allowed({ kind: 'read' }), 'denied')
    await provisionScope(begin)
    current()
    if (owner && !owner.active) {
      owner.close()
      owner = undefined
    }
    if (!owner) {
      const path = await storePath()
      current()
      const candidate = await openKnowledgeNative({
        addonPath,
        addonSha256,
        storePath: path,
        current,
        canUse: (_, action) => allowed({ kind: 'native', action }),
        canWrite: () => allowed({ kind: 'write' })
      })
      try {
        requireThat(allowed({ kind: 'read' }), 'denied')
        owner = candidate
      } catch (error) {
        candidate.close()
        throw error
      }
    }
    return owner
  }

  async function cancel(slot: Review) {
    if (review !== slot) {
      return
    }
    review = undefined
    clearTimeout(slot.timeout)
    slot.answer.reject(new KnowledgeFailure('denied'))
    // Let the host's finally release the Rust review before acknowledging cancellation.
    await slot.result.catch(() => {})
  }

  async function start(ticket: string, begin: Begin): Promise<KnowledgeResult> {
    const { operation } = begin
    const actor = identity.parse(current())
    const { hostId, projectId, viewerId, callerKey } = actor.principal
    requireThat(
      [hostId, projectId, viewerId, callerKey].every((value) => nativeId.safeParse(value).success),
      'denied'
    )
    const staging = operation.kind === 'remember' || operation.kind === 'stage'
    requireThat(actor.actor === (staging ? 'agent' : 'user'), 'denied')
    if (review && Atomics.load(review.begin.revoked, 0) !== 0) {
      await cancel(review)
    }
    requireThat(operation.kind !== 'review' || !review, 'unavailable')
    const opened = await prepare(begin)
    if (operation.kind === 'author') {
      return authorTurn(directory, profileId, begin, opened, allowed)
    }
    if (operation.kind === 'graph') {
      const permitted = () => allowed({ kind: 'graph' }) && current()
      const value = readWorld(operation.query, begin.revoked, permitted, opened.world)
      return { kind: 'graph', value }
    }
    const handle = opened.native
    const competing =
      operation.kind === 'recover' && review && sameScope(actor, review.begin.identity)
        ? review
        : undefined
    let obsolete = false
    const native = competing
      ? watchRecovery(handle, competing.base, () => {
          obsolete = true
        })
      : handle
    let base: number | undefined
    const invitation = Promise.withResolvers<Pick<Review, 'display' | 'base'>>()
    const answer = Promise.withResolvers<Answer>()
    function consent(display: () => Prompt) {
      requireThat(base !== undefined, 'denied')
      invitation.resolve({ display, base })
      return answer.promise
    }
    const host = createKnowledgeHost({
      profileId,
      receipts,
      current: () => ({
        profileId,
        identity: current(),
        native,
        consent,
        permissions: {
          canRetain: (record) => allowed({ kind: 'retain', record }),
          canUse: (request) => allowed({ kind: 'use', request }),
          authorize: (...args) => {
            if (args[1] === 'display') {
              base = args[0].binding.input.base
            }
            return allowed({ kind: 'authorize', args })
          }
        }
      })
    })
    switch (operation.kind) {
      case 'remember':
        host.remember(...operation.args)
        return { kind: 'remembered' }
      case 'stage':
        return { kind: 'staged', value: await host.port.stage(...operation.args) }
      case 'recover':
        try {
          return { kind: 'recovered', value: await host.recover(operation.draftId) }
        } finally {
          if (obsolete && competing && active) {
            await cancel(competing)
            send({ id: active.id, retiredTicket: competing.ticket })
          }
        }
      case 'review': {
        const result = host.requestDecision(operation.draftId)
        const offer = await Promise.race([
          invitation.promise,
          result.then(() => {
            throw new KnowledgeFailure('denied')
          })
        ])
        const slot: Review = {
          ticket,
          begin,
          ...offer,
          answer,
          result,
          timeout: setTimeout(() => void cancel(slot), 55_000)
        }
        review = slot
        try {
          current()
          return { kind: 'invited' }
        } catch (error) {
          await cancel(slot)
          throw error
        }
      }
      default:
        throw new KnowledgeFailure('invalid')
    }
  }

  async function run({ id, ticket, knowledge }: KnowledgeRequest): Promise<KnowledgeResult> {
    requireThat(!closed && !active && ticket, 'unavailable')
    try {
      if (knowledge.kind === 'begin') {
        active = { id, begin: knowledge }
        return await start(ticket, knowledge)
      }
      const slot = review
      requireThat(slot && slot.ticket === ticket, 'denied')
      active = { id, begin: slot.begin }
      let displayed = false
      try {
        if (knowledge.kind === 'cancel') {
          return { kind: 'cancelled' }
        }
        current()
        if (knowledge.kind === 'display') {
          requireThat(!slot.requestId, 'denied')
          const prompt = slot.display()
          slot.requestId = prompt.requestId
          displayed = true
          return { kind: 'display', prompt }
        }
        requireThat(
          knowledge.kind === 'answer' &&
            slot.requestId &&
            knowledge.answer.requestId === slot.requestId &&
            (knowledge.answer.choice === 'approve' || knowledge.answer.choice === 'decline'),
          'denied'
        )
        clearTimeout(slot.timeout)
        review = undefined
        slot.answer.resolve(knowledge.answer)
        return { kind: 'decision', value: await slot.result }
      } finally {
        if (!displayed) {
          await cancel(slot)
        }
      }
    } finally {
      active = undefined
    }
  }

  return {
    run,
    async close() {
      closed = true
      if (review) {
        await cancel(review)
      }
      owner?.close()
    }
  }
}
