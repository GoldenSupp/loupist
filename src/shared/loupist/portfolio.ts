import type { Position, PortfolioFrame } from '../rpc-contract/loupist-params'
export type Book = {
  book: string
  revision: number
  observedUs: number
  committedUs?: number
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
  supersededBy?: number
  reason?: 'book_advanced'
}
export type PortfolioReceipt = {
  requestId: string
  revision: number
  cursor: number
  objectRef: string
  status: 'committed' | 'proposed' | 'discarded' | 'approval_required' | 'resnapshot_required'
  proposalId?: string
  proposalStatus?: 'pending' | 'superseded' | 'closed'
}
export type PortfolioSnapshot = {
  books: Book[]
  pending: Proposal[]
  superseded?: Proposal[]
  cursor: number
  receipt?: PortfolioReceipt
}
