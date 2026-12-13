import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import type { GraphNode, GraphRecord } from './input'
import type { Labels } from './labels'
import { branches, refKey, type Cluster, type Projection, type Selection } from './projection'
import type { ProposedWorldEdge } from './world-proposal-state'

export const pageSize = 6

export function groupName(group: Cluster, labels: Labels): string {
  return [group.label ?? group.members[0].label, labels.number(group.members.length)].join(' · ')
}

export function recordName(record: GraphRecord, labels: Labels): string {
  return [record.label, record.revision, record.state === 'corrected' && labels.corrected]
    .filter(Boolean)
    .join(' · ')
}

export function Pager({
  offset,
  size,
  total,
  labels,
  move
}: {
  offset: number
  size: number
  total: number
  labels: Labels
  move: (offset: number) => void
}) {
  if (total <= size) {
    return null
  }
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      <Button
        type="button"
        size="toolbar"
        variant="ghost"
        disabled={!offset}
        onClick={() => move(offset - size)}
      >
        {labels.previous}
      </Button>
      <span aria-live="polite">
        {labels.number(offset + 1)}–{labels.number(Math.min(offset + size, total))} /{' '}
        {labels.number(total)}
      </span>
      <Button
        type="button"
        size="toolbar"
        variant="ghost"
        disabled={offset + size >= total}
        onClick={() => move(offset + size)}
      >
        {labels.next}
      </Button>
    </div>
  )
}

function Fan({ length }: { length: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 100 ${length * 100}`}
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full stroke-muted-foreground"
      fill="none"
    >
      {Array.from({ length }, (_, index) => {
        const y = index * 100 + 50
        const center = length * 50
        return (
          <path
            key={index}
            vectorEffect="non-scaling-stroke"
            d={`M0 ${center} C50 ${center} 50 ${y} 100 ${y}`}
          />
        )
      })}
    </svg>
  )
}

const EMPTY_PROPOSED_EDGES: readonly ProposedWorldEdge[] = []

export function Relations({
  graph,
  selection,
  list,
  labels,
  proposedEdges = EMPTY_PROPOSED_EDGES,
  onDismissProposedEdge,
  select
}: {
  graph: Projection
  selection: Selection
  list: boolean
  labels: Labels
  proposedEdges?: readonly ProposedWorldEdge[]
  onDismissProposedEdge?: (proposalId: string) => void
  select: (selection: Selection) => void
}) {
  const t = useTranslate()
  const [start, setStart] = useState(0)
  const links = branches(graph, selection)
  const offset = start < links.length ? start : 0
  const rows = links.slice(offset, offset + pageSize)
  const summary = selection.zoom === 'overview'
  const group = (node: GraphNode) => graph.membership.get(refKey(node))!
  const current = graph.nodes.get(selection.node)!
  const title = summary ? groupName(group(current), labels) : recordName(current, labels)
  const diagram = !list && rows.length > 0
  return (
    <section aria-label={labels.links} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="text-xs text-muted-foreground">
          {labels.links} · {labels.number(links.reduce((n, row) => n + row.count, 0))}
        </h4>
        <Pager
          offset={offset}
          size={pageSize}
          total={links.length}
          labels={labels}
          move={setStart}
        />
      </div>
      <div
        className={
          diagram
            ? 'grid items-center @md:grid-cols-[minmax(0,1fr)_10%_minmax(0,2fr)]'
            : 'space-y-2'
        }
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-auto min-h-14 w-full flex-col items-start justify-center whitespace-normal wrap-anywhere text-left"
          onClick={() => select({ node: selection.node, zoom: summary ? 'records' : 'evidence' })}
        >
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {summary ? labels.overview : labels.records}
          </span>
          <span className="font-medium text-foreground">{title}</span>
          <span className="text-2xs text-muted-foreground">
            {summary ? labels.explore : labels.evidence}
          </span>
        </Button>
        {diagram && (
          <div className="relative hidden self-stretch @md:block">
            <Fan length={rows.length} />
          </div>
        )}
        <ul className={diagram ? 'grid gap-2 @md:auto-rows-fr' : 'space-y-2'}>
          {rows.map(({ node, direction, count, edge }) => {
            const internal = summary && group(node) === group(current)
            const incoming = direction === 'inbound'
            const neighbor = summary ? groupName(group(node), labels) : recordName(node, labels)
            return (
              <li
                key={refKey(edge)}
                className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2"
              >
                <Button
                  type="button"
                  variant="ghost-inset"
                  size="sm"
                  className="h-auto min-h-10 min-w-0 flex-1 basis-28 justify-start text-start whitespace-normal wrap-anywhere"
                  onClick={() => select({ node: refKey(node), zoom: 'records' })}
                >
                  {diagram &&
                    (incoming ? (
                      <ArrowLeft aria-hidden="true" />
                    ) : (
                      <ArrowRight aria-hidden="true" />
                    ))}
                  <span className="min-w-0">
                    <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {internal ? labels.internal : labels[direction]} ·{' '}
                      {summary ? labels.number(count) : recordName(edge, labels)}
                    </span>
                    <span className="font-medium text-foreground">{neighbor}</span>
                  </span>
                </Button>
                {!summary && (
                  <Button
                    type="button"
                    size="toolbar"
                    variant="outline"
                    aria-label={`${labels.inspect} · ${edge.label} · ${neighbor}`}
                    onClick={() => select({ ...selection, zoom: 'evidence', edge: refKey(edge) })}
                  >
                    {labels.inspect}
                  </Button>
                )}
              </li>
            )
          })}
          {proposedEdges.map((edge) => (
            <li
              key={edge.proposalId}
              data-world-proposed-edge="true"
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/30 px-3 py-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary">{t('investment.ledger.proposed', 'Proposed')}</Badge>
                  <span className="text-2xs uppercase tracking-wider text-muted-foreground">
                    {edge.relation}
                  </span>
                </div>
                <p className="truncate font-medium text-foreground">{edge.toTitle}</p>
                <p className="truncate text-2xs text-muted-foreground">{edge.sourceDetail}</p>
              </div>
              {onDismissProposedEdge ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onDismissProposedEdge(edge.proposalId)}
                >
                  {t('investment.world.dismiss', 'Dismiss')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
