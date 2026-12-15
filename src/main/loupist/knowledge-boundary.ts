import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { id, time } from '../../shared/rpc-contract/loupist-execution-params'
import type { Principal } from './contract'
import { setupDraft } from './knowledge-setup'

const digest = lazyZodSchema(() => z.string().regex(/^[0-9a-f]{64}$/))
const text = lazyZodSchema(() => z.string().min(1))
export const identity = lazyZodSchema(() =>
  z.strictObject({
    principal: z.strictObject({
      hostId: text,
      projectId: text,
      workspaceId: text,
      viewerId: text,
      callerKey: text
    }),
    ownerKind: z.enum(['project', 'standaloneBot']),
    storeWorkspaceId: id,
    sessionId: id,
    epoch: text,
    actor: z.enum(['agent', 'user'])
  })
)
export type Identity = z.infer<typeof identity>

const fields = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    fields: z
      .array(z.strictObject({ id, label: text, kind: z.enum(['text', 'integer', 'boolean']) }))
      .min(1)
      .max(64),
    view: z.strictObject({ kind: z.literal('field'), fieldId: id }).nullable(),
    operations: z.array(z.never())
  })
)
const citation = lazyZodSchema(() =>
  z.strictObject({
    object: z.strictObject({ sourceId: id, objectId: id, revision: id, representation: id }),
    routeId: id,
    digest,
    selection: z.strictObject({ start: time, end: time.positive() }),
    selectedDigest: digest
  })
)
const document = lazyZodSchema(() =>
  z.union([
    z.strictObject({ settings: z.literal('off'), pins: z.array(z.never()) }),
    z.strictObject({ settings: z.strictObject({ fields }), pins: z.array(citation).max(16) })
  ])
)
const blank = lazyZodSchema(() =>
  z.strictObject({ settings: z.literal('blank'), pins: z.array(z.never()) })
)
export const snapshot = lazyZodSchema(() =>
  z.strictObject({
    revision: time,
    state: z.union([
      z.enum(['restricted', 'unsupported']),
      z.strictObject({ available: z.union([blank, document]) })
    ])
  })
)
export const staged = lazyZodSchema(() => z.strictObject({ draftId: id }))
export const draft = lazyZodSchema(() =>
  staged.extend({
    base: time,
    revision: time.positive(),
    intent: z.literal(''),
    questions: z.array(z.never()),
    rollbackFrom: z.null(),
    document
  })
)
export const review = lazyZodSchema(() =>
  z.strictObject({ draft, before: snapshot, previewHash: digest })
)
export const resolution = lazyZodSchema(() => z.strictObject({ fingerprint: digest, document }))
export const binding = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    creator: identity,
    input: setupDraft,
    draftRevision: z.literal(1),
    fingerprint: digest,
    documentHash: digest
  })
)
export type Binding = z.infer<typeof binding>

export const application = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    requestId: id,
    draftId: id,
    base: time,
    previewHash: digest
  })
)
export const receipt = lazyZodSchema(() =>
  z.strictObject({
    requestId: id,
    operation: z.literal('apply'),
    digest,
    draftId: id,
    draftRevision: time.positive(),
    revision: time.positive()
  })
)
export const decision = lazyZodSchema(() =>
  z.strictObject({
    user: identity,
    bindingHash: digest,
    apply: application,
    draftRevision: time.positive(),
    reviewHash: digest,
    state: z.enum(['offered', 'declined', 'pending', 'retired', 'committed']),
    receipt: receipt.optional()
  })
)
export type Decision = z.infer<typeof decision>

export type Call =
  | ({ action: 'stage' } & Binding['input'])
  | { action: 'draft'; version: 1; draftId: string }
  | ({ action: 'apply' } & Decision['apply'])
  | { action: 'receipt'; version: 1; requestId: string }
  | { action: 'inspect'; version: 1 }

export type Access = {
  identity: Identity
  binding: Binding
  draftId?: string
  decision?: Decision
}

// The bridge retains the original Rust Review. Only its serialized copy may reach the UI.
export type IssuedReview = {
  display: unknown
  confirm(access: Access, requestId: string): unknown
}

export class KnowledgeFailure extends Error {
  constructor(
    code:
      | 'invalid'
      | 'denied'
      | 'unsupported'
      | 'missing'
      | 'unconfirmed'
      | 'stale'
      | 'conflict'
      | 'setup-required'
      | 'missing-binary'
      | 'disabled'
      | 'unavailable'
  ) {
    super(code)
  }
}

// Trusted profile host. Recheck current grants and immutable provenance on every operation.
export type KnowledgeHost = {
  authenticate(principal: Principal): Identity | undefined
  // Fingerprint the full immutable resolution including hidden pins. Return its public document.
  resolve(creator: Identity, input: Binding['input']): z.infer<typeof resolution> | undefined
  authorize(
    access: Access,
    action: Call['action'] | 'preview' | 'confirm' | 'display' | 'deliver',
    revision?: number
  ): boolean
  // Synchronous in-process calls. Only definitive Rust failures throw KnowledgeFailure.
  call(access: Access, request: Call): unknown
  preview(access: Access, request: { action: 'preview'; version: 1; draftId: string }): IssuedReview
  // Trusted prompt only. Bind the actual user's answer to this issuance and application ID.
  decide(display: {
    user: Identity
    input: Binding['input']
    review: z.infer<typeof review>
    requestId: string
  }): Promise<{ requestId: string; choice: 'approve' | 'decline' }>
}
