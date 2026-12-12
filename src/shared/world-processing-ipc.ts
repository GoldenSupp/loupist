import type { PortfolioTarget } from './portfolio/desktop'
import type {
  WorldProcessingPreference,
  WorldProcessingRequest,
  WorldProcessingState
} from './world-processing'

export type WorldProcessingIPCRequest = { target: PortfolioTarget } & (
  | { op: 'state' }
  | { op: 'configure'; preference: WorldProcessingPreference; revision: string }
  | { op: 'run'; request: WorldProcessingRequest; title: string; previousRevisionId?: string }
  | { op: 'cancel'; requestId: string }
  | { op: 'discard'; proposalId: string }
)

export type WorldProcessingDraft = {
  proposalId: string
  from: string
  relation: string
  to: string
}

export type WorldProcessingIPCResult =
  | { ok: true; state: WorldProcessingState; draft?: WorldProcessingDraft }
  | { ok: false; reason: 'invalid' | 'unavailable' | 'cancelled' | 'stale' }

export type WorldProcessingIPC = (
  request: WorldProcessingIPCRequest
) => Promise<WorldProcessingIPCResult>
