import type { Position, PortfolioFrame } from '../rpc-contract/loupist-params'
export type Book = {
  book: string
  revision: number
  observedUs: number
  positions: Position[]
  stream: string
  seq: number
  stale: boolean
}
export type Proposal = {
  id: string
  frame: PortfolioFrame
  digest: string
  before: Position[]
  after: Position[]
  expires: number
  undo?: boolean
}
export type PortfolioReceipt = {
  requestId: string
  revision: number
  cursor: number
  objectRef: string
  status: 'committed' | 'proposed' | 'discarded' | 'approval_required' | 'resnapshot_required'
  proposalId?: string
}
export type PortfolioSnapshot = {
  books: Book[]
  pending: Proposal[]
  cursor: number
  receipt?: PortfolioReceipt
}
