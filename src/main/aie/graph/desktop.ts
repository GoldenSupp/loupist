import type { DecimalProvenance } from '../../../shared/lens-perspective'
import type { PortfolioTarget } from '../../../shared/portfolio/desktop'

export type GraphLease = {
  target: PortfolioTarget
  view: 'world' | 'lens'
  signal: AbortSignal
  current(): boolean
}

export type GraphDestination = Pick<
  PortfolioTarget,
  'viewer' | 'kind' | 'owner' | 'workspace' | 'instance' | 'sessionId'
> & {
  host: 'local'
  view: GraphLease['view']
}
type PublicScope = GraphDestination & { epoch: string }
type PublicRef = { id: string; revision: string }
export type PublicCitation = {
  sourceId: string
  objectId: string
  source: string
  object: string
  revision: string
  location: string
  excerpt: string
  provenance?: DecimalProvenance
}
type PublicRecord = PublicRef & {
  label: string
  state: 'active' | 'corrected'
  author?: string
  validFrom?: string
  validUntil?: string
  publishedAt?: string
  recordedAt?: string
  citations: PublicCitation[]
}
export type GraphPacket = {
  current: PublicScope
  revision: string
  nodes: PublicRef[]
  edges: PublicRef[]
  citations: PublicCitation[]
  snapshot: {
    schemaVersion: 1
    scope: PublicScope
    revision: string
    nodes: (PublicRecord & { group?: { id: string; label: string } })[]
    edges: (PublicRecord & { from: PublicRef; to: PublicRef })[]
  }
}
export type GraphDelivery = {
  deliver(packet: GraphPacket): void
  withdraw(): void
}
export type SubscribeDesktopGraph = (
  lease: GraphLease,
  deliver: GraphDelivery['deliver'],
  withdraw: GraphDelivery['withdraw']
) => Promise<boolean>
