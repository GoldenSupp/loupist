import type { HoldingStatement, PortfolioScope, PortfolioView } from './portfolio'

export type PortfolioProposal = Readonly<{
  sequence: number
  statement: HoldingStatement
  decide: (action: 'confirm' | 'discard') => void
}>

export type ConversationSnapshot = Readonly<{
  view: PortfolioView
  proposal: PortfolioProposal | null
  outcome: 'confirmed' | 'discarded' | 'rejected' | null
}>

// One trusted pane lifetime. Never expose the decision capability to chat or tools.
export type ConversationPortfolio = Readonly<{
  current: PortfolioScope
  agent: string
  paneTabId: string
  sessionTabId: string
  signal: AbortSignal
  getSnapshot: () => ConversationSnapshot | null
  subscribe: (notify: () => void) => () => void
  close: () => void
}>
