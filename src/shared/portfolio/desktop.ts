import type { SavedReply, SavedRequest } from './saved'
import type { ConversationSnapshot, PortfolioProposal } from './conversation'
import type {
  RegisteredViews,
  SettingsCommand,
  SettingsResult,
  ViewSelector
} from './knowledge-settings'

export type PortfolioTarget = {
  paneTabId: string
  sessionTabId: string
  sessionId: string
  agent: string
  workspace: string
  viewer: string
  kind: 'project' | 'bot'
  owner: string
  instance?: string
}

export const PAPER_POSITION_LIMIT = 256

export type PaperEntry = {
  name: string
  quantity: string
  unit: string
  replaceId?: string
}

export type PortfolioRequest =
  | { action: 'open'; target: PortfolioTarget }
  | { action: 'read' | 'close'; grantId: string }
  | { action: 'review'; grantId: string; revision: number; entry: PaperEntry }
  | { action: 'confirm' | 'discard'; grantId: string; reviewId: string }

export type PortfolioReply = Omit<ConversationSnapshot, 'proposal'> & {
  proposal: (Omit<PortfolioProposal, 'decide'> & { reviewId: string }) | null
}

export type KnowledgeOutcome = 'committed' | 'declined' | 'unavailable'
export type KnowledgeFields = { world?: string; lens?: string }

export function validFieldLabel(label: string) {
  return (
    label.length > 0 &&
    label.length <= 256 &&
    label === label.trim() &&
    label.isWellFormed() &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label) &&
    new TextEncoder().encode(label).length <= 256
  )
}

export type DesktopPortfolio = {
  prepareKnowledge: (target: PortfolioTarget, attempt?: string) => Promise<string | null>
  setupKnowledge: (grantId: string, proposal: KnowledgeFields) => Promise<KnowledgeOutcome>
  cancelPending: (attempt: string) => Promise<void>
  saved: (command: SavedRequest, attempt?: string) => Promise<SavedReply | null>
  request: (command: PortfolioRequest, attempt?: string) => Promise<PortfolioReply | null>
  onRevoked: (listener: (grantId: string, attempt?: string) => void) => () => void
  knowledgeSettings?: (grantId: string, command: SettingsCommand) => Promise<SettingsResult>
  knowledgeViews?: (scope: ViewSelector) => Promise<RegisteredViews | null>
}
