import { useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Button } from '../../ui/button'
import type { GraphNode, GraphRecord } from './input'
import type { Labels } from './labels'
import { branches, refKey, type Cluster, type Projection, type Selection } from './projection'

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

export function Relations({
  graph,
  selection,
  list,
  labels,
  select
}: {
  graph: Projection
  selection: Selection
  list: boolean
  labels: Labels
  select: (selection: Selection) => void
}) {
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
          variant="secondary"
          size="sm"
          className="h-auto min-h-10 w-full flex-col whitespace-normal wrap-anywhere"
          onClick={() => select({ node: selection.node, zoom: summary ? 'records' : 'evidence' })}
        >
          <span>{title}</span>
          <span className="text-xs">{summary ? labels.explore : labels.evidence}</span>
        </Button>
        {diagram && (
          <div className="relative hidden self-stretch @md:block">
            <Fan length={rows.length} />
          </div>
        )}
        <ul
          className={
            diagram
              ? 'grid divide-y border-s ps-2 @md:auto-rows-fr @md:border-s-0 @md:ps-0'
              : 'divide-y'
          }
        >
          {rows.map(({ node, direction, count, edge }) => {
            const internal = summary && group(node) === group(current)
            const incoming = direction === 'inbound'
            const neighbor = summary ? groupName(group(node), labels) : recordName(node, labels)
            return (
              <li key={refKey(edge)} className="flex min-w-0 flex-wrap items-center gap-1 py-1">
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
                    <span className="block text-xs text-muted-foreground">
                      {internal ? labels.internal : labels[direction]} ·{' '}
                      {summary ? labels.number(count) : recordName(edge, labels)}
                    </span>
                    {neighbor}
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
        </ul>
      </div>
    </section>
  )
}
