import type { Identity } from './knowledge-boundary'
import type { AuthorCommand, AuthorResult } from './world/operation'
export type Provision = {
  profileId: string
  addonPath: string
  addonSha256: string
  desktopSetup?: boolean
}
export type Scope = { hostId: string; ownerKind: Identity['ownerKind']; projectId: string }

// One generation per authenticated route. Abort synchronously on any change, including re-grants.
export type KnowledgeSession = {
  author?(value: AuthorCommand): boolean
  profileId: string
  identity: Identity
  signal: AbortSignal
  permissions: {
    canRead(identity: Identity): boolean
    canWrite(identity: Identity): boolean
  }
}

export type ProfileKnowledgeOptions<Context> = Provision & {
  current(context: Context): KnowledgeSession | undefined
  invalidate(scope: Scope, headRevision: number): void
}

export type Begin = {
  kind: 'begin'
  identity: Identity
  revoked: Int32Array
  operation: { kind: 'author'; value: AuthorCommand }
}
export type KnowledgeResult = { kind: 'author'; value: AuthorResult }
export type Permission = { kind: 'read' | 'author' }
export type PolicyRequest = { id: number; permission: Permission; verdict: Int32Array }

export type KnowledgeRequest = { id: number; ticket: string; knowledge: Begin }
export type KnowledgeReply = { id: number; knowledge: KnowledgeResult } | PolicyRequest

export type DispatchKnowledge = (
  ticket: string,
  turn: Begin,
  signal: AbortSignal,
  check: (permission: Permission) => boolean
) => Promise<KnowledgeResult>
