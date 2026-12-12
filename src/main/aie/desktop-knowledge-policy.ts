import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { validFieldLabel } from '../../shared/portfolio/desktop'
import { key, requireThat } from './contract'
import type { Identity } from './knowledge-boundary'
import type { KnowledgeDefinition } from './knowledge-resolution'
import type { KnowledgeSession, Prompt } from './knowledge-operations'

export const localFields = lazyZodSchema(() => {
  const label = z.string().refine(validFieldLabel)
  return z
    .strictObject({ world: label.optional(), lens: label.optional() })
    .refine((v) => !!(v.world || v.lens))
})

type Fields = z.infer<typeof localFields>
type Grants = { access: boolean; retain: boolean; draft: boolean }

// A released profile owner can keep its object identity. Never revive that generation.
export function admittedKnowledgeSession(
  controller: AbortController,
  authentic: () => boolean,
  assertAdmission: () => void
) {
  return () => {
    if (controller.signal.aborted) {
      return false
    }
    try {
      if (authentic()) {
        assertAdmission()
        return true
      }
    } catch {
      // Losing the owner token has the same effect as losing the session.
    }
    controller.abort()
    return false
  }
}

type Session = {
  profileId: string
  signal: AbortSignal
  current(): boolean
  creator: Identity
  user: Identity
  grants: Grants
  approve(signal: AbortSignal): Promise<boolean>
}

// Only local, user-supplied labels. No renderer-provided references, operations or private pins.
export function localSetupPolicy(session: Session, labels: Fields) {
  const { profileId, signal, creator, user, grants } = session
  const sourceId = randomUUID()
  function source(slot: keyof Fields) {
    // Both v1 slots point to the same reviewed source when only one field was supplied.
    const objectId = labels[slot] ? slot : slot === 'world' ? 'lens' : 'world'
    const text = labels[objectId]
    requireThat(text, 'denied')
    return {
      sourceId,
      objectId,
      revision: '1',
      representation: 'text',
      digest: createHash('sha256').update(text).digest('hex')
    }
  }
  const refs = { vaultId: randomUUID(), worldRef: randomUUID(), lensRef: randomUUID() }
  const input = { ...refs, version: 1 as const, base: 0, requestId: randomUUID() }
  const value: KnowledgeDefinition = {
    world: source('world'),
    lens: source('lens'),
    document: {
      settings: {
        fields: {
          version: 1,
          fields: (['world', 'lens'] as const).flatMap((id) => {
            const label = labels[id]
            return label ? [{ id, label, kind: 'text' as const }] : []
          }),
          view: null,
          operations: []
        }
      },
      pins: []
    }
  }
  const expected = structuredClone({ creator, refs, value })
  let draftId: string | undefined
  let approved: Pick<Prompt, 'requestId' | 'review'> | undefined
  const allowed = () => !signal.aborted && grants.access && session.current()
  const writable = () => allowed() && grants.draft && grants.retain

  const consent: NonNullable<KnowledgeSession['consent']> = {
    async ready(active) {
      active.throwIfAborted()
      requireThat(writable(), 'denied')
    },
    async decide({ requestId, user: actor, input: request, review }, active) {
      active.throwIfAborted()
      requireThat(
        writable() &&
          same(user, actor) &&
          same(input, request) &&
          review.draft.draftId === draftId &&
          review.draft.base === 0 &&
          same(review.draft.document, value.document) &&
          same(review.before, {
            revision: 0,
            state: { available: { settings: 'blank', pins: [] } }
          }),
        'denied'
      )
      const publish = await session.approve(active)
      active.throwIfAborted()
      requireThat(writable(), 'denied')
      if (publish) {
        approved = { requestId, review }
      }
      return { requestId, choice: publish ? 'approve' : 'decline' }
    }
  }

  function current(actor: Identity): KnowledgeSession | undefined {
    const bound = () => actor === (draftId ? user : creator)
    if (!bound() || !allowed()) {
      return undefined
    }
    return {
      profileId,
      signal,
      identity: actor,
      consent: actor === user ? consent : undefined,
      permissions: {
        canRead: (candidate) => bound() && same(candidate, actor) && allowed(),
        canWrite: (candidate) => bound() && same(candidate, actor) && writable(),
        canRepair: () => false,
        canRetain: (record) => bound() && same(record, expected) && writable(),
        canUse: (request) =>
          bound() &&
          same(request.current, actor) &&
          same(request.creator, creator) &&
          same(request.refs, expected.refs) &&
          same(request.value, expected.value) &&
          allowed(),
        authorize(access, action) {
          const link = access.binding
          if (
            !bound() ||
            !writable() ||
            !same(actor, access.identity) ||
            !same(link.creator, creator) ||
            !same(input, link.input) ||
            link.documentHash !== key('knowledge.document', value.document)
          ) {
            return false
          }
          if (actor === creator) {
            return action === 'stage' || action === 'draft' || action === 'deliver'
          }
          if (!draftId || access.draftId !== draftId) {
            return false
          }
          if (action === 'confirm' || action === 'apply') {
            const decision = access.decision
            return (
              !!approved &&
              decision?.state === 'pending' &&
              same(decision.user, user) &&
              decision.bindingHash === key('knowledge.binding', link) &&
              decision.apply.base === 0 &&
              decision.apply.requestId === approved.requestId &&
              decision.apply.draftId === draftId &&
              decision.apply.previewHash === approved.review.previewHash &&
              decision.reviewHash === key('knowledge.review', approved.review)
            )
          }
          return ['draft', 'preview', 'inspect', 'display', 'deliver'].includes(action)
        }
      }
    }
  }
  return {
    refs,
    input,
    value,
    stage: () => current(creator),
    review(id: string) {
      requireThat(id && !draftId && writable(), 'denied')
      draftId = id
      return () => current(user)
    }
  }
}
