import type { Perspective } from './lens-perspective'
import type { PortfolioTarget } from './portfolio/desktop'

export const WORLD_SOURCE_BYTES = 1024
export const WORLD_LABEL_BYTES = 96

export type WorldFact = {
  lens?: Perspective
  title: string
  source: string
  /** UTF-16 offsets into the unchanged source, end exclusive. */
  start: number
  end: number
  from: string
  relation: string
  to: string
}

export type WorldProposal = {
  from: string
  relation: string
  to: string
  provider: string
  model: string
  runId: string
  edited: boolean
}

export type WorldRevision = WorldFact & {
  proposal?: WorldProposal
  revisionId: string
  previousRevisionId?: string
  recordedAt: string
  current: boolean
  available: boolean
}

export type WorldEdit =
  | (WorldFact & {
      op: 'save'
      requestId: string
      previousRevisionId?: string
      proposalId?: string
      reviewed: true
      available: boolean
    })
  | { op: 'remove'; requestId: string; revisionId: string }

export type WorldEditorRequest = { target: PortfolioTarget; view?: 'world' | 'lens' } & (
  | { op: 'open' | 'close' }
  | WorldEdit
)

export type WorldEditorResult =
  | { ok: false; reason: 'invalid' | 'unavailable' | 'cancelled' }
  | {
      ok: true
      revisions: WorldRevision[]
      receipt?: { requestId: string; revisionId: string }
    }

export type WorldEditor = (request: WorldEditorRequest) => Promise<WorldEditorResult>
