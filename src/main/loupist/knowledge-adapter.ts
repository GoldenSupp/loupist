import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { id } from '../../shared/rpc-contract/loupist-execution-params'
import { key, requireThat, type Principal } from './contract'
import {
  application,
  binding,
  draft,
  identity,
  KnowledgeFailure,
  receipt,
  resolution,
  review,
  snapshot,
  staged,
  type Access,
  type Binding,
  type Call,
  type Decision,
  type IssuedReview,
  type KnowledgeHost
} from './knowledge-boundary'
import { KnowledgeReceipts } from './knowledge-receipts'
import { verifyRetainedBinding } from './knowledge-resolution'
import { setupDraft, type KnowledgeSetupPort } from './knowledge-setup'
import type { Receipts } from './receipts'

function verifyDraft(link: Binding, draftId: string, value: unknown) {
  const parsed = draft.parse(value)
  requireThat(
    parsed.draftId === draftId &&
      parsed.base === link.input.base &&
      parsed.revision === link.draftRevision &&
      key('knowledge.document', parsed.document) === link.documentHash,
    'stale'
  )
}

async function protect<T>(action: () => T | Promise<T>) {
  try {
    return await action()
  } catch (error) {
    if (error instanceof KnowledgeFailure) {
      throw error
    }
    if (error instanceof Error && ['denied', 'conflict', 'stale'].includes(error.message)) {
      throw new Error(error.message)
    }
    throw new KnowledgeFailure('unavailable')
  }
}

export function createKnowledgeSetup(store: Receipts, host: KnowledgeHost) {
  const ledger = new KnowledgeReceipts(store)

  function authenticate(principal: Principal) {
    const current = identity.safeParse(host.authenticate({ ...principal }))
    requireThat(current.success && isDeepStrictEqual(current.data.principal, principal), 'denied')
    return current.data
  }

  function check(
    access: Access,
    action: Parameters<KnowledgeHost['authorize']>[1],
    revision?: number
  ) {
    const live = authenticate(access.identity.principal)
    requireThat(
      isDeepStrictEqual(live, access.identity) &&
        host.authorize(structuredClone(access), action, revision) === true,
      'denied'
    )
    const bindingState = store.transaction((db) => verifyRetainedBinding(db, access.binding))
    requireThat(bindingState !== 'conflict', 'conflict')
  }

  function call(access: Access, request: Call) {
    check(access, request.action)
    return host.call(structuredClone(access), request)
  }

  const port: KnowledgeSetupPort = {
    stage: (principal, input) =>
      protect(() => {
        const parsed = setupDraft.safeParse(input)
        if (!parsed.success) {
          throw new KnowledgeFailure('invalid')
        }
        const creator = authenticate(principal)
        const resolved = resolution.safeParse(
          host.resolve(structuredClone(creator), { ...parsed.data })
        )
        requireThat(resolved.success, 'denied')
        const link = binding.parse({
          version: 1,
          creator,
          input: parsed.data,
          draftRevision: 1,
          fingerprint: resolved.data.fingerprint,
          documentHash: key('knowledge.document', resolved.data.document)
        })
        const access = { identity: creator, binding: link }
        check(access, 'stage')
        const saved = ledger.reserve(link)
        const original = saved === null ? access : { ...access, draftId: id.parse(saved) }
        const { draftId } = staged.parse(call(original, { action: 'stage', ...link.input }))
        const scoped = { ...access, draftId }
        if (saved === null) {
          verifyDraft(link, draftId, call(scoped, { action: 'draft', version: 1, draftId }))
          check(scoped, 'stage')
          ledger.attach(link, draftId)
        } else {
          requireThat(saved === draftId, 'conflict')
        }
        check(scoped, 'deliver')
        return { draftId }
      })
  }

  function resume(principal: Principal, draftId: string) {
    const user = authenticate(principal)
    requireThat(user.actor === 'user', 'denied')
    const { link, current } = ledger.read(user, id.parse(draftId))
    return { identity: user, binding: link, draftId, decision: current }
  }

  function reconcile(access: Access, current: Decision, value: unknown) {
    const committed = receipt.parse(value)
    const { apply } = current
    requireThat(
      committed.requestId === apply.requestId &&
        committed.draftId === apply.draftId &&
        committed.draftRevision === current.draftRevision &&
        committed.revision === apply.base + 1 &&
        (!current.receipt || isDeepStrictEqual(current.receipt, committed)),
      'conflict'
    )
    let saved = current
    if (!current.receipt) {
      // Recording a recovered receipt is a write even if Rust already committed.
      check(access, 'apply')
      saved = ledger.transition(current, 'committed', committed)
    }
    const scoped = { ...access, decision: saved }
    const head = snapshot.parse(call(scoped, { action: 'inspect', version: 1 }))
    requireThat(head.revision >= committed.revision, 'stale')
    if (head.revision === committed.revision && typeof head.state === 'object') {
      requireThat(
        key('knowledge.document', head.state.available) === access.binding.documentHash,
        'conflict'
      )
    }
    check(scoped, 'deliver', head.revision)
    return { committedRevision: committed.revision, headRevision: head.revision }
  }

  function publish(access: Access, pending: Decision, issued?: IssuedReview) {
    const scoped = { ...access, decision: pending }
    const { apply } = pending
    let result: unknown
    try {
      if (issued) {
        check(scoped, 'confirm')
        const approved = application.safeParse(
          issued.confirm(structuredClone(scoped), apply.requestId)
        )
        if (!approved.success || !isDeepStrictEqual(approved.data, apply)) {
          throw new KnowledgeFailure('unavailable')
        }
      }
      result = call(scoped, { action: 'apply', ...apply })
    } catch (error) {
      if (
        error instanceof KnowledgeFailure &&
        ['stale', 'conflict', 'unconfirmed'].includes(error.message)
      ) {
        check(scoped, 'apply')
        ledger.transition(pending, 'retired')
      }
      throw error
    }
    return reconcile(scoped, pending, result)
  }

  function requestDecision(principal: Principal, draftId: string) {
    return protect(async () => {
      const access = resume(principal, draftId)
      const { identity: user, binding: link } = access
      const scoped = { identity: user, binding: link, draftId }
      check(scoped, 'preview')
      requireThat(
        access.decision?.state !== 'pending' && access.decision?.state !== 'committed',
        'conflict'
      )
      if (!Number.isSafeInteger(link.input.base + 1)) {
        throw new KnowledgeFailure('unsupported')
      }
      const issued = host.preview(structuredClone(scoped), {
        action: 'preview',
        version: 1,
        draftId
      })
      const shown = review.parse(issued.display)
      verifyDraft(link, draftId, shown.draft)
      requireThat(
        shown.before.revision === link.input.base && shown.before.state !== 'unsupported',
        'stale'
      )
      const requestId = randomUUID()
      const offered: Decision = {
        user,
        bindingHash: key('knowledge.binding', link),
        apply: {
          version: 1,
          requestId,
          draftId,
          base: link.input.base,
          previewHash: shown.previewHash
        },
        draftRevision: shown.draft.revision,
        reviewHash: key('knowledge.review', shown),
        state: 'offered'
      }
      check({ ...scoped, decision: offered }, 'display', shown.before.revision)
      ledger.offer(offered)
      const answer = await host.decide(
        structuredClone({ user, input: link.input, review: shown, requestId })
      )
      requireThat(answer?.requestId === requestId, 'denied')
      check({ ...scoped, decision: offered }, 'display', shown.before.revision)
      if (answer.choice === 'decline') {
        ledger.transition(offered, 'declined')
        return { status: 'declined' as const }
      }
      requireThat(answer.choice === 'approve', 'denied')
      // Only the winner of this durable transition can ever invoke the trusted confirmation.
      const pending = ledger.transition(offered, 'pending')
      return { status: 'committed' as const, ...publish(scoped, pending, issued) }
    })
  }

  function recover(principal: Principal, draftId: string) {
    return protect(() => {
      const access = resume(principal, draftId)
      const current = access.decision
      requireThat(
        current &&
          isDeepStrictEqual(access.identity, current.user) &&
          (current.state === 'pending' || current.state === 'committed'),
        'denied'
      )
      const found = call(access, {
        action: 'receipt',
        version: 1,
        requestId: current.apply.requestId
      })
      if (found !== null) {
        return reconcile(access, current, found)
      }
      requireThat(current.state === 'pending', 'conflict')
      return publish(access, current)
    })
  }

  return { port, requestDecision, recover }
}
