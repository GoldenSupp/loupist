import type { Access, Identity, KnowledgeHost } from './knowledge-boundary'
import type { createKnowledgeHost } from './knowledge-host'
import type { KnowledgeResolutionPolicy } from './knowledge-resolution'
import type { KnowledgeSetupPort } from './knowledge-setup'
import type { GraphAuthority } from './graph/reader'
import type { WorldCommand, WorldResult } from './graph/world'
import type { AuthorCommand, AuthorResult } from './world/operation'

type Host = ReturnType<typeof createKnowledgeHost>
type Permissions = KnowledgeResolutionPolicy & Pick<KnowledgeHost, 'authorize'>
export type Prompt = Parameters<KnowledgeHost['decide']>[0]
export type Answer = Awaited<ReturnType<KnowledgeHost['decide']>>
export type Provision = {
  profileId: string
  addonPath: string
  addonSha256: string
  desktopSetup?: boolean
}
export type Scope = { hostId: string; ownerKind: Identity['ownerKind']; projectId: string }

// One generation per authenticated route. Abort synchronously on any change, including re-grants.
export type KnowledgeSession = {
  graph?: GraphAuthority
  author?(value: AuthorCommand): boolean
  profileId: string
  identity: Identity
  signal: AbortSignal
  permissions: Permissions & {
    canRead(identity: Identity): boolean
    canWrite(identity: Identity): boolean
    canRepair(access: Access): boolean
  }
  consent?: {
    ready(signal: AbortSignal): Promise<void>
    decide(prompt: Prompt, signal: AbortSignal): Promise<Answer>
  }
}

export type ProfileKnowledgeOptions<Context> = Provision & {
  current(context: Context): KnowledgeSession | undefined
  invalidate(scope: Scope, headRevision: number): void
}

export type KnowledgeOperation =
  | { kind: 'author'; value: AuthorCommand }
  | { kind: 'graph'; query: WorldCommand }
  | { kind: 'remember'; args: Parameters<Host['remember']> }
  | { kind: 'stage'; args: Parameters<KnowledgeSetupPort['stage']> }
  | { kind: 'review' | 'recover'; draftId: string }

export type KnowledgeTurn =
  | { kind: 'begin'; identity: Identity; revoked: Int32Array; operation: KnowledgeOperation }
  | { kind: 'display' | 'cancel' }
  | { kind: 'answer'; answer: Answer }

export type Begin = Extract<KnowledgeTurn, { kind: 'begin' }>

export type KnowledgeResult =
  | { kind: 'author'; value: AuthorResult }
  | { kind: 'graph'; value: WorldResult }
  | { kind: 'remembered' | 'invited' | 'cancelled' }
  | { kind: 'staged'; value: Awaited<ReturnType<KnowledgeSetupPort['stage']>> }
  | { kind: 'display'; prompt: Prompt }
  | { kind: 'decision'; value: Awaited<ReturnType<Host['requestDecision']>> }
  | { kind: 'recovered'; value: Awaited<ReturnType<Host['recover']>> }

export type Permission =
  | { kind: 'read' | 'write' | 'graph' | 'author' }
  | { kind: 'native'; action: Parameters<Permissions['authorize']>[1] }
  | { kind: 'retain'; record: Parameters<Permissions['canRetain']>[0] }
  | { kind: 'use'; request: Parameters<Permissions['canUse']>[0] }
  | { kind: 'authorize'; args: Parameters<Permissions['authorize']> }

export type PolicyRequest = { id: number; permission: Permission; verdict: Int32Array }
export type ReviewRetired = { id: number; retiredTicket: string }
export type KnowledgeRequest = { id: number; ticket: string; knowledge: KnowledgeTurn }
export type KnowledgeReply =
  | { id: number; knowledge: KnowledgeResult }
  | PolicyRequest
  | ReviewRetired
export type DispatchKnowledge = (
  ticket: string,
  turn: KnowledgeTurn,
  signal: AbortSignal,
  check: (permission: Permission) => boolean
) => Promise<KnowledgeResult>
