import type { LensRequest, LensDesk } from './lens'
import type { WorldPage, WorldQuery } from './world-query'
export type { WorldPage, WorldQuery, WorldHit, WorldNode, WorldEdge } from './world-query'
import type { ConnectorRank, ImportTicket, ImportPreview } from './import'
import type { Program, ProgramRequest, ProgramControl } from '../rpc-contract/program-params'
import type { WorldRevision } from '../world-editor'
import type { WorldProcessingState, WorldStorageState } from '../world-processing'
import type { KnowledgeRequest, PortfolioRequest } from '../rpc-contract/loupist-params'
import type {
  PortfolioSnapshot,
  PortfolioReceipt,
  PortfolioHistory,
  PortfolioSummaryResult
} from './portfolio'
export type Domain = 'knowledge' | 'portfolio'
export type Source = {
  capabilities?: string[]
  desktopOnly?: string[]
  rank?: ConnectorRank
  id: string
  kind: string
  name: string
  status: string
}
export type Notice = {
  workspace: string
  domain: Domain | 'programs'
  cursor?: number
  requestId?: string
  revoked?: boolean
  lensAlert?: boolean
  chatKnowledge?: boolean
}
export type ChatKnowledgeRequest =
  | { selector: string; action: 'get'; sessionId?: string }
  | { selector: string; action: 'setWorkspaceDefault'; enabled: boolean; sessionId?: string }
  | { selector: string; action: 'setSessionOverride'; sessionId: string; enabled: boolean | null }
export type ChatKnowledgeState = {
  workspaceDefault: boolean
  sessionOverride: boolean | null
  effective: boolean
  hasSources: boolean
}
export type Control = {
  selector: string
  action: 'initializeWorld' | 'access' | 'accept' | 'reject'
  domain: Domain
  id?: string
}
export type ResearchDraft = {
  preset?: string
  blocked?: 'stale' | 'unavailable'
  id: string
  summary: string
  fact?: {
    from: string
    relation: string
    to: string
    title: string
    excerpt: string
    revision: string
    raw: string
  }
}
export type Access = {
  pending: ResearchDraft[]
}
export type HubSnapshot = {
  world?: WorldStorageState
  imports?: ImportTicket[]
  pendingDisconnects?: string[]
  sources: Source[]
  native: boolean
}
export type NotePage = {
  hits: { objectId: string; location: string; revision: string; start: number; lineCount: number }[]
  cursor: number | null
  skipped: number
}
export type WorkspaceApi = {
  lensDesk?(request: LensRequest & { selector: string }): Promise<LensDesk>
  programWorkspaces(): Promise<string[]>
  programs(request: ProgramRequest | ProgramControl): Promise<Program[]>
  portfolio(request: PortfolioRequest & { action: 'list' }): Promise<PortfolioSnapshot>
  portfolio(request: PortfolioRequest & { action: 'history' }): Promise<PortfolioHistory>
  portfolio(request: PortfolioRequest & { action: 'summary' }): Promise<PortfolioSummaryResult>
  portfolio(
    request: Exclude<PortfolioRequest, { action: 'list' | 'history' | 'summary' }>
  ): Promise<PortfolioReceipt>
  portfolio(
    request: PortfolioRequest
  ): Promise<PortfolioSnapshot | PortfolioReceipt | PortfolioHistory | PortfolioSummaryResult>
  worldQuery(request: WorldQuery & { selector: string; requestId: string }): Promise<WorldPage>
  knowledge(
    request: KnowledgeRequest & { action: 'world'; verb: 'graph' | 'search' | 'paths' | 'compare' }
  ): Promise<WorldPage>
  knowledge(request: KnowledgeRequest & { action: 'previewImport' }): Promise<ImportPreview>
  knowledge(request: KnowledgeRequest & { action: 'sources' }): Promise<HubSnapshot>
  knowledge(
    request: KnowledgeRequest & { action: 'world' | 'lens'; verb: 'list' }
  ): Promise<WorldRevision[]>
  knowledge(
    request: KnowledgeRequest & { action: 'world'; verb: 'models' }
  ): Promise<WorldProcessingState>
  knowledge(
    request: KnowledgeRequest & { action: 'search' | 'browse'; source: string }
  ): Promise<NotePage | { status: string }>
  knowledge(request: KnowledgeRequest): Promise<unknown>
  control(request: Control): Promise<Access>
  chatKnowledge?(request: ChatKnowledgeRequest): Promise<ChatKnowledgeState>
  subscribe(listener: (notice: Notice) => void): () => void
}
