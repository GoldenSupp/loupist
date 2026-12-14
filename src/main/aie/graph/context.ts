import type { GraphDestination } from './desktop'
import type { GraphAuthority } from './reader'
import type { Identity } from '../knowledge-boundary'
import type { KnowledgeSession } from '../knowledge-operations'
import type { registerProfileKnowledge } from '../receipt-client'

export type Client = ReturnType<typeof registerProfileKnowledge<() => KnowledgeSession | undefined>>
export type WorldContext = {
  identity: Identity
  profileId: string
  scope: GraphDestination
  client: Client
  signal: AbortSignal
  check(): void
}
export type Publisher = {
  signal: AbortSignal
  resolve(context: WorldContext): GraphAuthority | undefined | Promise<GraphAuthority | undefined>
}
