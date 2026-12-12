import type { Citation, InvestmentScope } from '../investment-state'

export type GraphView = 'world' | 'lens'
export type GraphScope = Readonly<
  InvestmentScope & {
    view: GraphView
    sessionId: string
    epoch: string
  }
>

export type GraphRef = Readonly<{ id: string; revision: string }>
export type GraphRecord = GraphRef &
  Readonly<{
    label: string
    state: 'active' | 'corrected' | 'withdrawn'
    author?: string
    validFrom?: string
    validUntil?: string
    publishedAt?: string
    recordedAt?: string
    citations: readonly Readonly<Citation>[]
  }>
export type GraphNode = GraphRecord &
  Readonly<{
    group?: Readonly<{ id: string; label: string }>
  }>
export type GraphEdge = GraphRecord & Readonly<{ from: GraphRef; to: GraphRef }>

export type GraphSnapshot = Readonly<{
  schemaVersion: 1
  scope: GraphScope
  revision: string
  nodes: readonly GraphNode[]
  edges: readonly GraphEdge[]
}>

// The host resolves the current grant independently of the published projection.
export type GraphInput = Readonly<{
  current: GraphScope
  revision: string
  signal: AbortSignal
  nodes: readonly GraphRef[]
  edges: readonly GraphRef[]
  citations: readonly Readonly<Citation>[]
  snapshot: GraphSnapshot
}>
