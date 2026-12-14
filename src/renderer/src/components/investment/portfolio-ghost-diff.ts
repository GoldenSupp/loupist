import type { PortfolioProposal } from '../../../../shared/portfolio/conversation'
import type { Holding, PortfolioView } from '../../../../shared/portfolio/portfolio'
import type { SavedReview } from '../../../../shared/portfolio/saved'

export type PortfolioSourceKind = 'chat' | 'script' | 'mcp' | 'stream' | 'paper' | 'saved'

export type PortfolioGhostRow = {
  proposalId: string
  positionId?: string
  op: 'add' | 'update' | 'remove'
  name: string
  market?: string
  currency?: string
  unit: string
  beforeQuantity?: string
  afterQuantity?: string
  sourceKind: PortfolioSourceKind
  sourceDetail: string
  observedUs: number
}

export type PortfolioLedgerRow =
  | {
      kind: 'confirmed'
      position: PortfolioView['positions'][number]
      sourceKind: PortfolioSourceKind
      pendingGhost?: PortfolioGhostRow
    }
  | {
      kind: 'ghost-add'
      ghost: PortfolioGhostRow
    }

export type ConfirmedPortfolioTotals = {
  positionCount: number
  quantitiesByUnit: ReadonlyMap<string, number>
}

export const PORTFOLIO_SOURCE_LABELS: Record<PortfolioSourceKind, string> = {
  chat: 'Chat',
  script: 'Script',
  mcp: 'MCP',
  stream: 'Stream',
  paper: 'Paper',
  saved: 'Saved'
}

export function localizedPortfolioSourceLabel(
  t: (key: string, defaultText: string) => string,
  kind: PortfolioSourceKind
): string {
  switch (kind) {
    case 'chat':
      return t('investment.portfolioView.source.chat', 'Chat')
    case 'script':
      return t('investment.portfolioView.source.script', 'Script')
    case 'mcp':
      return 'MCP'
    case 'stream':
      return t('investment.portfolioView.source.stream', 'Stream')
    case 'paper':
      return t('investment.portfolioView.source.paper', 'Paper')
    case 'saved':
      return t('investment.portfolioView.source.saved', 'Manual')
  }
}

export function resolvePortfolioSourceKind(scope: PortfolioView['scope']): PortfolioSourceKind {
  if (scope.origin === 'conversation') {
    if (scope.sourceId === 'saved-manual') {
      return 'saved'
    }
    if (scope.sourceId === 'local-entry') {
      return 'paper'
    }
    return 'chat'
  }
  if (scope.mode === 'live') {
    return 'stream'
  }
  return 'mcp'
}

export function savedReviewToGhostRow(
  review: SavedReview,
  sourceKind: PortfolioSourceKind = 'saved',
  sourceDetail = 'Local profile review'
): PortfolioGhostRow {
  const before = review.before
  const after = review.after
  const op: PortfolioGhostRow['op'] = !after ? 'remove' : before ? 'update' : 'add'
  const primary = after ?? before
  return {
    proposalId: review.reviewId,
    positionId: before?.positionId ?? after?.positionId,
    op,
    name: primary?.name ?? '',
    market: primary?.market ?? undefined,
    currency: primary?.currency ?? undefined,
    unit: primary?.unit ?? '',
    beforeQuantity: before?.quantity.value,
    afterQuantity: after?.quantity.value,
    sourceKind,
    sourceDetail,
    observedUs: Date.now() * 1000
  }
}

export function conversationProposalToGhostRow(
  proposal: PortfolioProposal,
  existing: PortfolioView['positions'],
  sourceKind: PortfolioSourceKind = 'chat'
): PortfolioGhostRow {
  const [holding] = proposal.statement.holdings
  const matched = existing.find((item) => item.holding.positionId === holding.positionId)
  return {
    proposalId: `conv-${proposal.sequence}`,
    positionId: holding.positionId,
    op: matched ? 'update' : 'add',
    name: holding.name,
    market: holding.market ?? undefined,
    currency: holding.currency ?? undefined,
    unit: holding.unit,
    beforeQuantity: matched?.holding.quantity.value,
    afterQuantity: holding.quantity.value,
    sourceKind,
    sourceDetail: proposal.statement.text,
    observedUs: proposal.statement.observedUs
  }
}

/** Merges confirmed positions with in-place dashed proposed ghost rows without mutating confirmed rows. */
export function buildPortfolioLedgerRows(
  confirmedPositions: readonly PortfolioView['positions'][number][],
  ghostRows: readonly PortfolioGhostRow[],
  defaultSourceKind: PortfolioSourceKind = 'saved'
): PortfolioLedgerRow[] {
  const ghostByPositionId = new Map<string, PortfolioGhostRow>()
  const addedGhosts: PortfolioGhostRow[] = []
  for (const ghost of ghostRows) {
    if (ghost.op !== 'add' && ghost.positionId) {
      ghostByPositionId.set(ghost.positionId, ghost)
    } else {
      addedGhosts.push(ghost)
    }
  }
  const rows: PortfolioLedgerRow[] = confirmedPositions.map((position) => ({
    kind: 'confirmed',
    position,
    sourceKind: defaultSourceKind,
    pendingGhost: ghostByPositionId.get(position.holding.positionId)
  }))
  for (const ghost of addedGhosts) {
    rows.push({ kind: 'ghost-add', ghost })
  }
  return rows
}

/** Computes totals strictly from confirmed positions; proposed ghost diffs are always excluded. */
export function computeConfirmedTotals(
  confirmedPositions: readonly PortfolioView['positions'][number][]
): ConfirmedPortfolioTotals {
  const quantitiesByUnit = new Map<string, number>()
  for (const { holding } of confirmedPositions) {
    const parsed = Number(holding.quantity.value)
    if (Number.isFinite(parsed)) {
      quantitiesByUnit.set(holding.unit, (quantitiesByUnit.get(holding.unit) ?? 0) + parsed)
    }
  }
  return {
    positionCount: confirmedPositions.length,
    quantitiesByUnit
  }
}

/** Exports confirmed rows only; proposed ghost diffs are never emitted to CSV. */
export function exportConfirmedPositionsCsv(
  confirmedPositions: readonly { holding: Holding }[]
): string {
  const header = 'positionId,name,market,currency,quantity,unit'
  const lines = confirmedPositions.map(({ holding }) =>
    [
      holding.positionId,
      holding.name,
      holding.market ?? '',
      holding.currency ?? '',
      holding.quantity.value,
      holding.unit
    ]
      .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
      .join(',')
  )
  return [header, ...lines].join('\n')
}
