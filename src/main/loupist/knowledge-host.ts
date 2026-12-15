import { isDeepStrictEqual } from 'node:util'
import { key, requireThat } from './contract'
import { createKnowledgeSetup } from './knowledge-adapter'
import {
  identity,
  KnowledgeFailure,
  type Access,
  type Call,
  type Decision,
  type Identity,
  type KnowledgeHost
} from './knowledge-boundary'
import { KnowledgeReceipts } from './knowledge-receipts'
import {
  createKnowledgeResolution,
  type KnowledgeDefinition,
  type KnowledgeResolutionPolicy
} from './knowledge-resolution'
import type { KnowledgeSetupPort } from './knowledge-setup'
import type { Receipts } from './receipts'

type Prompt = Parameters<KnowledgeHost['decide']>[0]
type Consent = (display: () => Prompt) => ReturnType<KnowledgeHost['decide']>
type RetainedReview = {
  display: unknown
  confirm(user: Identity, approved: Decision['apply']): unknown
  // Discard unconsumed native state. Cleanup must be idempotent and nonthrowing.
  release(): void
}

export type KnowledgeNative = {
  stage(
    creator: Identity,
    request: Extract<Call, { action: 'stage' }>,
    document: KnowledgeDefinition['document']
  ): unknown
  call(user: Identity, request: Exclude<Call, { action: 'stage' }>): unknown
  preview(user: Identity, request: Parameters<KnowledgeHost['preview']>[1]): RetainedReview
}

export type KnowledgeProfile = {
  profileId: string
  receipts: Receipts
  // Return nothing without an authenticated account and a current, verified session.
  current():
    | {
        profileId: string
        identity: Identity
        permissions: KnowledgeResolutionPolicy & { authorize: KnowledgeHost['authorize'] }
        native?: KnowledgeNative
        consent?: Consent
      }
    | undefined
}

export function createKnowledgeHost(profile: KnowledgeProfile) {
  const { profileId, receipts } = profile
  const ledger = new KnowledgeReceipts(receipts)
  function session(expected?: Identity) {
    let live
    try {
      live = profile.current()
    } catch {
      throw new KnowledgeFailure('unavailable')
    }
    const parsed = identity.safeParse(live?.identity)
    requireThat(
      profileId &&
        live?.profileId === profileId &&
        parsed.success &&
        (!expected || isDeepStrictEqual(expected, parsed.data)),
      'denied'
    )
    const { native, consent } = live
    if (
      !native ||
      typeof native.stage !== 'function' ||
      typeof native.call !== 'function' ||
      typeof native.preview !== 'function' ||
      typeof consent !== 'function'
    ) {
      throw new KnowledgeFailure('unavailable')
    }
    return { identity: parsed.data, native, consent, permissions: live.permissions }
  }

  const resolver = createKnowledgeResolution(receipts, {
    canRetain: (record) => session(record.creator).permissions.canRetain(record),
    canUse: (request) => session(request.current).permissions.canUse(request)
  })

  function remember(refs: Parameters<typeof resolver.remember>[1], value: KnowledgeDefinition) {
    resolver.remember(session().identity, refs, value)
  }

  // Keep a separate retained review and decision for each outstanding prompt.
  async function run<T>(
    kind: 'stage' | 'review' | 'recover',
    invoke: (adapter: ReturnType<typeof createKnowledgeSetup>, current: Identity) => Promise<T>
  ) {
    const { identity: current, native, consent } = session()
    if (kind !== 'stage') {
      requireThat(current.actor === 'user', 'denied')
    }
    function live() {
      const active = session(current)
      requireThat(active.native === native && active.consent === consent, 'denied')
      return active
    }
    let retained: RetainedReview | undefined
    let offer: Access | undefined
    let approved: Decision | undefined
    let delivery: { access: Access; revision?: number } | undefined

    function permitted(
      access: Access,
      action: Parameters<KnowledgeHost['authorize']>[1],
      revision?: number
    ) {
      requireThat(isDeepStrictEqual(access.identity, current), 'denied')
      const value = resolver.recover(access)
      requireThat(value, 'denied')
      const permissions = live().permissions
      try {
        if (['stage', 'display', 'confirm', 'apply'].includes(action)) {
          const { creator, input } = access.binding
          const { vaultId, worldRef, lensRef } = input
          const refs = { vaultId, worldRef, lensRef }
          requireThat(
            permissions.canRetain(structuredClone({ creator, refs, value })) === true,
            'denied'
          )
        }
        requireThat(
          permissions.authorize(structuredClone(access), action, revision) === true,
          'denied'
        )
      } catch {
        throw new KnowledgeFailure('denied')
      }
      return value
    }

    const host: KnowledgeHost = {
      authenticate: () => live().identity,
      resolve: resolver.resolve,
      authorize(access, action, revision) {
        permitted(access, action, revision)
        if (action === 'display') {
          offer = access
        }
        if (action === 'deliver') {
          delivery = { access, revision }
        }
        return true
      },
      call(access, request) {
        const actor = structuredClone(current)
        if (request.action === 'stage') {
          const value = permitted(access, 'stage')
          return native.stage(actor, request, value.document)
        }
        return native.call(actor, request)
      },
      preview(_access, request) {
        const review = native.preview(structuredClone(current), request)
        retained = review
        requireThat(
          typeof review.confirm === 'function' && typeof review.release === 'function',
          'unavailable'
        )
        return {
          display: review.display,
          confirm(access, requestId) {
            const decision = approved
            approved = undefined
            requireThat(
              decision &&
                decision.apply.requestId === requestId &&
                key('knowledge.approval', access.decision) ===
                  key('knowledge.approval', { ...decision, state: 'pending' }),
              'denied'
            )
            return review.confirm(structuredClone(current), structuredClone(decision.apply))
          }
        }
      },
      async decide(prompt) {
        const access = offer
        const decision = access?.decision
        requireThat(
          access &&
            decision &&
            decision.state === 'offered' &&
            decision.apply.requestId === prompt.requestId &&
            decision.reviewHash === key('knowledge.review', prompt.review) &&
            isDeepStrictEqual(prompt.user, current) &&
            isDeepStrictEqual(prompt.input, access.binding.input),
          'denied'
        )
        let open = true
        let displayed = false
        try {
          const answer = await consent(() => {
            requireThat(open && !displayed, 'denied')
            const latest = ledger.read(current, decision.apply.draftId)
            requireThat(
              isDeepStrictEqual(latest.current, decision) &&
                isDeepStrictEqual(latest.link, access.binding),
              'stale'
            )
            const { draft, before } = prompt.review
            permitted(access, 'draft')
            const fresh = native.call(structuredClone(current), {
              action: 'draft',
              version: 1,
              draftId: draft.draftId
            })
            requireThat(isDeepStrictEqual(fresh, draft), 'stale')
            permitted(access, 'inspect', before.revision)
            const head = native.call(structuredClone(current), { action: 'inspect', version: 1 })
            requireThat(isDeepStrictEqual(head, before), 'stale')
            permitted(access, 'display', before.revision)
            displayed = true
            return structuredClone(prompt)
          })
          requireThat(displayed && answer?.requestId === prompt.requestId, 'denied')
          if (answer.choice === 'approve') {
            approved = decision
          }
          return { requestId: answer.requestId, choice: answer.choice }
        } finally {
          open = false
        }
      }
    }
    let released = true
    let result: T
    try {
      result = await invoke(createKnowledgeSetup(receipts, host), current)
    } finally {
      try {
        retained?.release()
      } catch {
        released = false
      }
    }
    if (!released) {
      throw new KnowledgeFailure('unavailable')
    }
    const pending = delivery ?? (offer && { access: offer, revision: offer.binding.input.base })
    requireThat(pending, 'denied')
    permitted(pending.access, 'deliver', pending.revision)
    return result
  }

  const port: KnowledgeSetupPort = {
    stage: (principal, input) => run('stage', (adapter) => adapter.port.stage(principal, input))
  }
  return {
    port,
    remember,
    requestDecision: (draftId: string) =>
      run('review', (adapter, current) => adapter.requestDecision(current.principal, draftId)),
    recover: (draftId: string) =>
      run('recover', (adapter, current) => adapter.recover(current.principal, draftId))
  }
}
