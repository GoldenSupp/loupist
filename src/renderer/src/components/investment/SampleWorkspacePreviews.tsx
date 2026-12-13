import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { PortfolioAlertSeparationCard, PortfolioLedgerTable } from './PortfolioLedgerTable'
import {
  PORTFOLIO_SOURCE_LABELS,
  type PortfolioGhostRow,
  type PortfolioSourceKind
} from './portfolio-ghost-diff'
import { createSamplePortfolioPositions } from './sample-research-data'
import {
  createSampleWorldProposalState,
  dismissProposedWorldEdge,
  acceptProposedWorldEdge
} from './knowledge-graph/world-proposal-state'

const SAMPLE_SOURCES: readonly { kind: PortfolioSourceKind; detail: string }[] = [
  { kind: 'chat', detail: 'Earnings review: "I now hold 18 LUMA shares."' },
  { kind: 'script', detail: 'reconcile_positions.py · run #42 · 18 shares' },
  { kind: 'mcp', detail: 'broker-ledger-mcp · rev 2026-10-29 · 18 shares' },
  { kind: 'stream', detail: 'local-feed · seq 1084 · 18 shares' },
  { kind: 'paper', detail: 'Manual paper draft · 18 shares' }
]

/** Interactive read-only sample portfolio with source provenance, dashed ghost diff, and separate alert card. */
export function SamplePortfolioPreview({
  workspaceTitle
}: {
  workspaceTitle: string
}): React.JSX.Element {
  const t = useTranslate()
  const [positions, setPositions] = useState(createSamplePortfolioPositions)
  const [sourceKind, setSourceKind] = useState<PortfolioSourceKind>('chat')
  const [ghostPending, setGhostPending] = useState(true)
  const [alertEnabled, setAlertEnabled] = useState(false)

  const currentSource = SAMPLE_SOURCES.find((item) => item.kind === sourceKind) ?? SAMPLE_SOURCES[0]
  const lumaConfirmed = positions.find((p) => p.holding.name === 'LUMA')
  const ghostRows: PortfolioGhostRow[] = ghostPending
    ? [
        {
          proposalId: `sample-${sourceKind}`,
          positionId: lumaConfirmed?.holding.positionId ?? 'sample-luma',
          op: lumaConfirmed ? 'update' : 'add',
          name: 'LUMA',
          market: 'XNAS',
          currency: 'USD',
          unit: 'shares',
          beforeQuantity: lumaConfirmed?.holding.quantity.value,
          afterQuantity: '18',
          sourceKind,
          sourceDetail: currentSource.detail,
          observedUs: Date.UTC(2026, 9, 29, 20, 5, 0) * 1000
        }
      ]
    : []

  const handleSave = (): void => {
    setPositions((prev) =>
      prev.map((row) =>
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {SAMPLE_SOURCES.map((source) => (
            <Button
              key={source.kind}
              type="button"
              size="xs"
              variant={sourceKind === source.kind ? 'secondary' : 'outline'}
              onClick={() => {
                setSourceKind(source.kind)
                setGhostPending(true)
              }}
            >
              {PORTFOLIO_SOURCE_LABELS[source.kind]}
            </Button>
          ))}
        </div>
        {!ghostPending ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setPositions(createSamplePortfolioPositions())
              setGhostPending(true)
            }}
          >
            {t('investment.sample.resetDiff', 'Reset sample diff')}
          </Button>
        ) : null}
      </div>

      <PortfolioLedgerTable
        positions={positions}
        ghostRows={ghostRows}
        defaultSourceKind="saved"
        destinationLabel={`${workspaceTitle} · Sample book`}
        onSave={handleSave}
        onDiscard={() => setGhostPending(false)}
      />

      <PortfolioAlertSeparationCard
        alertEnabled={alertEnabled}
        onToggleAlert={() => setAlertEnabled((prev) => !prev)}
      />
    </div>
  )
}

/** Rectangular hairline World node cards and dashed proposed edge preview with safe Dismiss. */
export function SampleWorldGraphCard(): React.JSX.Element {
  const t = useTranslate()
  const [graph, setGraph] = useState(createSampleWorldProposalState)
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-luma')
  const selectedNode =
    graph.confirmedNodes.find((n) => n.id === selectedNodeId) ?? graph.confirmedNodes[0]

  return (
    <section
      aria-label={t('investment.world.previewLabel', 'World graph preview')}
      className="space-y-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">
            {t('investment.world.publishedHeading', 'Published World')}
          </h3>
          <Badge variant="outline">
            {t('investment.world.counts', '{{nodes}} nodes · {{edges}} edges', {
              nodes: graph.confirmedNodes.length,
              edges: graph.confirmedEdges.length
            })}
          </Badge>
        </div>
        {graph.proposedEdges.length === 0 ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setGraph(createSampleWorldProposalState())}
          >
            {t('investment.world.resetGraph', 'Reset sample graph')}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-2">
          {graph.confirmedNodes.map((node) => {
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
                <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {node.type}
                </span>
                <span className="text-xs font-medium text-foreground">{node.title}</span>
                {node.meta ? (
                  <span className="text-2xs text-muted-foreground">{node.meta}</span>
                ) : null}
                {node.eventDate || node.publishedAt ? (
                  <span className="font-mono text-2xs text-muted-foreground">
                    {t(
                      'investment.world.eventPublished',
                      'Event {{eventDate}} · Published {{publishedAt}}',
                      {
                        eventDate: node.eventDate ?? '',
                        publishedAt: node.publishedAt ?? ''
                      }
                    )}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        <div className="space-y-2">
          {graph.confirmedEdges.map((edge) => {
            const from = graph.confirmedNodes.find((n) => n.id === edge.fromId)
            const to = graph.confirmedNodes.find((n) => n.id === edge.toId)
            return (
              <div
                key={edge.id}
                data-world-confirmed-edge="true"
                className="flex flex-col gap-0.5 rounded-md border border-border bg-background px-3 py-2 text-xs"
              >
                <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('investment.world.confirmedEdge', 'Confirmed edge · {{relation}}', {
                    relation: edge.relation
                  })}
                </span>
                <span className="font-medium text-foreground">
                  {from?.title ?? edge.fromId} → {to?.title ?? edge.toId}
                </span>
              </div>
            )
          })}

          {graph.proposedEdges.map((proposal) => (
            <div
              key={proposal.proposalId}
              data-world-proposed-edge="true"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/30 px-3 py-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary">{t('investment.ledger.proposed', 'Proposed')}</Badge>
                  <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                  {t('investment.world.saveEdge', 'Save edge')}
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
    </section>
  )
}
