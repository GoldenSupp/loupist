import type { DecimalProvenance } from './lens-perspective'
import type { PortfolioTarget } from './portfolio/desktop'

export type PublishedView = 'world' | 'lens'
type Scope = Omit<PortfolioTarget, 'agent' | 'paneTabId' | 'sessionTabId'> & {
  host: 'local'
  view: PublishedView
  epoch: string
}
type Ref = { id: string; revision: string }
type Passage = {
  sourceId: string
  objectId: string
  revision: string
  source: string
  object: string
  location: string
  excerpt: string
  provenance?: DecimalProvenance
}
type Entry = Ref & {
  label: string
  state: 'active' | 'corrected'
  author?: string
  validFrom?: string
  validUntil?: string
  publishedAt?: string
  recordedAt?: string
  citations: Passage[]
}
export type PublishedGraphPacket = {
  current: Scope
  revision: string
  nodes: Ref[]
  edges: Ref[]
  citations: Passage[]
  snapshot: {
    schemaVersion: 1
    scope: Scope
    revision: string
    nodes: (Entry & { group?: { id: string; label: string } })[]
    edges: (Entry & { from: Ref; to: Ref })[]
  }
}

export type GraphCommand =
  | { action: 'prepare'; sequence: number; view: PublishedView; target: PortfolioTarget }
  | { action: 'subscribe' | 'close'; id: string }
export type GraphUpdate = { id: string; sequence: number; packet: PublishedGraphPacket | null }

export type DesktopGraph = {
  subscribe: (
    target: PortfolioTarget,
    view: PublishedView,
    receive: (packet: PublishedGraphPacket | null) => void
  ) => () => void
}
