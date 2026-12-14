import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { PortfolioView } from '../../../../shared/portfolio/portfolio'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { PortfolioLedgerTable } from './PortfolioLedgerTable'
import type { PortfolioGhostRow, PortfolioSourceKind } from './portfolio-ghost-diff'
import { createSamplePortfolioPositions } from './sample-research-data'
import {
  acceptProposedWorldEdge,
  createSampleWorldProposalState,
  dismissProposedWorldEdge,
  displayWorldProposalState,
  localizedWorldNodeType
} from './knowledge-graph/world-proposal-state'
import { SampleWorldGraphDiagram } from './knowledge-graph/SampleWorldGraphDiagram'

export const SAMPLE_PORTFOLIO_SOURCE_KINDS: readonly PortfolioSourceKind[] = [
  'chat',
  'script',
  'mcp',
  'stream',
  'paper'
]

function sampleSourceDetail(
  t: (key: string, defaultText: string) => string,
  kind: PortfolioSourceKind
): string {
  switch (kind) {
    case 'chat':
      return t('investment.sample.source.chat', 'Earnings review: "I now hold 18 LUMA shares."')
    case 'script':
      return t('investment.sample.source.script', 'reconcile_positions.py · run #42')
    case 'mcp':
      return t('investment.sample.source.mcp', 'broker-ledger-mcp · rev 2026-10-29')
    case 'stream':
      return t('investment.sample.source.stream', 'local-feed · seq 1084')
    case 'paper':
    case 'saved':
      return t('investment.sample.source.paper', 'Paper simulation · 18 shares')
  }
}

export function buildSampleGhostRows(
  t: (key: string, defaultText: string) => string,
  positions: readonly PortfolioView['positions'][number][],
  sourceKind: PortfolioSourceKind,
  ghostPending: boolean
): PortfolioGhostRow[] {
  if (!ghostPending) {
    return []
  }
  const luma = positions.find((p) => p.holding.name === 'LUMA')
  return [
    {
      proposalId: `sample-${sourceKind}`,
      positionId: luma?.holding.positionId ?? 'sample-luma',
      op: luma ? 'update' : 'add',
      name: 'LUMA',
      market: 'XNAS',
      currency: 'USD',
      unit: 'shares',
      beforeQuantity: luma?.holding.quantity.value,
      afterQuantity: '18',
      sourceKind,
      sourceDetail: sampleSourceDetail(t, sourceKind),
      observedUs: Date.UTC(2026, 9, 29, 20, 5, 0) * 1000
    }
  ]
}

export function SamplePortfolioPreview({
  workspaceTitle,
  positions: controlledPositions,
  onPositionsChange,
  sourceKind: controlledSourceKind,
  ghostPending: controlledGhostPending,
  onGhostPendingChange,
  showSource = false,
  showCurrency = false,
  showDetails = false
}: {
  workspaceTitle: string
  positions?: readonly PortfolioView['positions'][number][]
  onPositionsChange?: (next: PortfolioView['positions'][number][]) => void
  sourceKind?: PortfolioSourceKind
  ghostPending?: boolean
  onGhostPendingChange?: (pending: boolean) => void
  showSource?: boolean
  showCurrency?: boolean
  showDetails?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [localPositions, setLocalPositions] = useState(createSamplePortfolioPositions)
  const [localGhostPending, setLocalGhostPending] = useState(true)

  const positions = controlledPositions ?? localPositions
  const sourceKind = controlledSourceKind ?? 'chat'
  const ghostPending = controlledGhostPending ?? localGhostPending
  const setPositions = onPositionsChange ?? setLocalPositions
  const setGhostPending = onGhostPendingChange ?? setLocalGhostPending
  const ghostRows = buildSampleGhostRows(t, positions, sourceKind, ghostPending)

  const handleSave = (): void => {
    setPositions(
      positions.map((row) =>
        row.holding.positionId === 'sample-luma'
          ? {
              ...row,
              holding: { ...row.holding, quantity: { value: '18', scale: 0 } }
            }
          : row
      )
    )
    setGhostPending(false)
  }

  return (
    <PortfolioLedgerTable
      positions={positions}
      ghostRows={ghostRows}
      defaultSourceKind="saved"
      destinationLabel={showDetails ? workspaceTitle : undefined}
      showSource={showSource}
      showCurrency={showCurrency}
      showDetails={showDetails}
      onSave={handleSave}
      onDiscard={() => setGhostPending(false)}
    />
  )
}

export function SampleWorldGraphCard({
  viewMode = 'cards',
  showDates = false,
  showRevisions = false,
  onCite
}: {
  viewMode?: 'cards' | 'graph'
  showDates?: boolean
  showRevisions?: boolean
  onCite?: (text: string) => void
} = {}): React.JSX.Element {
  const t = useTranslate()
  const [graph, setGraph] = useState(createSampleWorldProposalState)
  const displayGraph = displayWorldProposalState(graph, t)
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-luma')
  const selectedNode =
    displayGraph.confirmedNodes.find((n) => n.id === selectedNodeId) ??
    displayGraph.confirmedNodes[0]

  return (
    <section
      aria-label={t('investment.world.previewLabel', 'Research graph')}
      className="space-y-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">
            {t('investment.world.entitiesHeading', 'Research Graph')}
          </h3>
          <Badge variant="outline">
            {t('investment.world.counts', '{{nodes}} entities · {{edges}} links', {
              nodes: displayGraph.confirmedNodes.length,
              edges: displayGraph.confirmedEdges.length
            })}
          </Badge>
          {showRevisions ? (
            <Badge variant="secondary">v{displayGraph.confirmedEdges.length + 1}</Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {selectedNode && onCite ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() =>
                onCite([selectedNode.title, selectedNode.meta].filter(Boolean).join(' — '))
              }
            >
              {t('investment.citeSelection', 'Cite')}
            </Button>
          ) : null}
          {graph.proposedEdges.length === 0 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setGraph(createSampleWorldProposalState())}
            >
              {t('investment.world.resetGraph', 'Reset preview')}
            </Button>
          ) : null}
        </div>
      </div>

      {viewMode === 'graph' ? (
        <SampleWorldGraphDiagram
          graph={displayGraph}
          selectedNodeId={selectedNode?.id ?? 'node-luma'}
          onSelectNode={setSelectedNodeId}
          onAcceptProposal={(proposalId) =>
            setGraph((prev) => acceptProposedWorldEdge(prev, proposalId))
          }
          onDismissProposal={(proposalId) =>
            setGraph((prev) => dismissProposedWorldEdge(prev, proposalId))
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="space-y-2">
            {displayGraph.confirmedNodes.map((node) => {
              const active = node.id === selectedNode?.id
              return (
                <button
                  key={node.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedNodeId(node.id)}
                  className={
                    active
                      ? 'flex w-full flex-col gap-0.5 rounded-md border border-ring bg-accent px-3 py-2 text-left'
                      : 'flex w-full flex-col gap-0.5 rounded-md border border-border bg-background px-3 py-2 text-left hover:bg-accent'
                  }
                >
                  <span className="text-3xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {localizedWorldNodeType(node.type, t)}
                  </span>
                  <span className="text-xs font-medium text-foreground">{node.title}</span>
                  {node.meta ? (
                    <span className="text-2xs text-muted-foreground">{node.meta}</span>
                  ) : null}
                  {showDates && (node.eventDate || node.publishedAt) ? (
                    <span className="font-mono text-2xs text-muted-foreground">
                      {[node.eventDate, node.publishedAt].filter(Boolean).join(' · ')}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>

          <div className="space-y-2">
            {displayGraph.confirmedEdges.map((edge) => {
              const from = displayGraph.confirmedNodes.find((n) => n.id === edge.fromId)
              const to = displayGraph.confirmedNodes.find((n) => n.id === edge.toId)
              return (
                <div
                  key={edge.id}
                  data-world-confirmed-edge="true"
                  className="flex flex-col gap-0.5 rounded-md border border-border bg-background px-3 py-2 text-xs"
                >
                  <span className="text-3xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {edge.relation}
                  </span>
                  <span className="font-medium text-foreground">
                    {from?.title ?? edge.fromId} → {to?.title ?? edge.toId}
                  </span>
                </div>
              )
            })}

            {displayGraph.proposedEdges.map((proposal) => (
              <div
                key={proposal.proposalId}
                data-world-proposed-edge="true"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/25 px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="secondary">{t('investment.ledger.proposed', 'Proposed')}</Badge>
                    <span className="text-3xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {proposal.relation}
                    </span>
                  </div>
                  <p className="font-medium text-foreground">
                    {proposal.fromTitle} → {proposal.toTitle}
                  </p>
                  <p className="text-2xs text-muted-foreground">{proposal.sourceDetail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setGraph((prev) => acceptProposedWorldEdge(prev, proposal.proposalId))
                    }
                  >
                    {t('investment.world.saveEdge', 'Apply')}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      setGraph((prev) => dismissProposedWorldEdge(prev, proposal.proposalId))
                    }
                  >
                    {t('investment.world.dismiss', 'Dismiss')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
