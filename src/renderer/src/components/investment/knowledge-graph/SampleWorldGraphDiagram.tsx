import { useTranslate } from '@/i18n/use-translate'
import { localizedWorldNodeType, type WorldProposalState } from './world-proposal-state'

const ORB_COORDS: readonly { cx: number; cy: number; hub?: boolean }[] = [
  { cx: 18, cy: 50 },
  { cx: 50, cy: 25, hub: true },
  { cx: 82, cy: 50 },
  { cx: 50, cy: 76 }
]

function curvedEdgePath(
  from: { cx: number; cy: number },
  to: { cx: number; cy: number },
  bend = 4.5
): string {
  const mx = (from.cx + to.cx) / 2
  const my = (from.cy + to.cy) / 2
  const dx = to.cx - from.cx
  const dy = to.cy - from.cy
  const len = Math.hypot(dx, dy) || 1
  const qx = mx + (-dy / len) * bend
  const qy = my + (dx / len) * bend
  return `M ${from.cx} ${from.cy} Q ${qx.toFixed(2)} ${qy.toFixed(2)} ${to.cx} ${to.cy}`
}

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
      ORB_COORDS[index % ORB_COORDS.length] ?? ORB_COORDS[0]
    ])
  )

  return (
    <div className="space-y-3">
      <div className="relative h-64 overflow-hidden rounded-md border border-border bg-background/70">
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 size-full"
        >
          {graph.confirmedEdges.map((edge, idx) => {
            const from = coordsById.get(edge.fromId)
            const to = coordsById.get(edge.toId)
            if (!from || !to) {
              return null
            }
            return (
              <path
                key={edge.id}
                d={curvedEdgePath(from, to, idx % 2 === 0 ? 4 : -4)}
                fill="none"
                className="stroke-border"
                strokeWidth={0.75}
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
              <path
                key={proposal.proposalId}
                d={curvedEdgePath(from, to, -5)}
                fill="none"
                className="stroke-status-warning-border"
                strokeWidth={0.9}
                strokeDasharray="2.2 1.6"
              />
            )
          })}
        </svg>

        {graph.confirmedNodes.map((node, index) => {
          const coord = ORB_COORDS[index % ORB_COORDS.length] ?? ORB_COORDS[0]
          const active = node.id === selectedNodeId
          const orbSize = coord.hub ? 'size-11' : 'size-9'
          return (
            <button
              key={node.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectNode(node.id)}
              style={{
                left: `${coord.cx}%`,
                top: `${coord.cy}%`,
                transform: 'translate(-50%, -22px)'
              }}
              className="group absolute flex flex-col items-center gap-1 text-center outline-none"
            >
              <span
                className={
                  active
                    ? `${orbSize} flex items-center justify-center rounded-full border-2 border-ring bg-card shadow-xs ring-4 ring-ring/20`
                    : `${orbSize} flex items-center justify-center rounded-full border border-border bg-card shadow-xs transition-colors group-hover:border-foreground/50 group-hover:bg-accent`
                }
              >
                <span
                  className={
                    active
                      ? 'size-2.5 rounded-full bg-foreground'
                      : 'size-2 rounded-full bg-muted-foreground/75 group-hover:bg-foreground'
                  }
                />
              </span>
              <span className="max-w-36 truncate rounded-md bg-background/85 px-2 py-0.5 text-xs font-medium text-foreground shadow-2xs backdrop-blur-xs">
                {node.title}
              </span>
              <span className="rounded bg-background/75 px-1.5 text-3xs font-medium uppercase tracking-wider text-muted-foreground">
                {localizedWorldNodeType(node.type, t)}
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
