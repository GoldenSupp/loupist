import { useTranslate } from '@/i18n/use-translate'
import { localizedWorldNodeType, type WorldProposalState } from './world-proposal-state'

const NODE_COORDS: readonly { leftPct: number; topPct: number; cx: number; cy: number }[] = [
  { leftPct: 3, topPct: 34, cx: 16, cy: 52 },
  { leftPct: 37, topPct: 8, cx: 50, cy: 26 },
  { leftPct: 70, topPct: 34, cx: 84, cy: 52 },
  { leftPct: 37, topPct: 64, cx: 50, cy: 82 }
]

export function SampleWorldGraphDiagram({
  graph,
  selectedNodeId,
  onSelectNode,
  onAcceptProposal,
  onDismissProposal
}: {
  graph: WorldProposalState
  selectedNodeId: string
  onSelectNode: (id: string) => void
  onAcceptProposal: (proposalId: string) => void
  onDismissProposal: (proposalId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const coordsById = new Map(
    graph.confirmedNodes.map((node, index) => [
      node.id,
      NODE_COORDS[index % NODE_COORDS.length] ?? NODE_COORDS[0]
    ])
  )

  return (
    <div className="space-y-3">
      <div className="relative h-56 overflow-hidden rounded-md border border-border bg-background/60">
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 size-full"
        >
          {graph.confirmedEdges.map((edge) => {
            const from = coordsById.get(edge.fromId)
            const to = coordsById.get(edge.toId)
            if (!from || !to) {
              return null
            }
            return (
              <line
                key={edge.id}
                x1={from.cx}
                y1={from.cy}
                x2={to.cx}
                y2={to.cy}
                className="stroke-border"
                strokeWidth={0.7}
              />
            )
          })}
          {graph.proposedEdges.map((proposal) => {
            const from = coordsById.get(proposal.fromId)
            const to = coordsById.get(proposal.toId)
            if (!from || !to) {
              return null
            }
            return (
              <line
                key={proposal.proposalId}
                x1={from.cx}
                y1={from.cy}
                x2={to.cx}
                y2={to.cy}
                className="stroke-status-warning-border"
                strokeWidth={0.85}
                strokeDasharray="2.2 1.6"
              />
            )
          })}
        </svg>

        {graph.confirmedNodes.map((node, index) => {
          const coord = NODE_COORDS[index % NODE_COORDS.length] ?? NODE_COORDS[0]
          const active = node.id === selectedNodeId
          return (
            <button
              key={node.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectNode(node.id)}
              style={{ left: `${coord.leftPct}%`, top: `${coord.topPct}%` }}
              className={
                active
                  ? 'absolute w-[27%] rounded-md border border-ring bg-card px-2.5 py-2 text-left shadow-xs'
                  : 'absolute w-[27%] rounded-md border border-border bg-card px-2.5 py-2 text-left hover:bg-accent'
              }
            >
              <span className="block truncate text-3xs font-semibold uppercase tracking-wider text-muted-foreground">
                {localizedWorldNodeType(node.type, t)}
              </span>
              <span className="block truncate text-xs font-medium text-foreground">
                {node.title}
              </span>
            </button>
          )
        })}
      </div>

      {graph.proposedEdges.map((proposal) => (
        <div
          key={proposal.proposalId}
          data-world-proposed-edge="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/25 px-3 py-2 text-xs"
        >
          <div className="min-w-0">
            <span className="font-medium text-foreground">
              {proposal.fromTitle} → {proposal.toTitle}
            </span>
            <span className="ml-2 text-2xs text-muted-foreground">
              {proposal.relation} · {proposal.sourceDetail}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onAcceptProposal(proposal.proposalId)}
              className="text-2xs font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground"
            >
              {t('investment.world.saveEdge', 'Apply')}
            </button>
            <button
              type="button"
              onClick={() => onDismissProposal(proposal.proposalId)}
              className="text-2xs text-muted-foreground hover:text-foreground"
            >
              {t('investment.world.dismiss', 'Dismiss')}
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
