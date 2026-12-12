import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent
} from 'react'
import { Button } from '../../ui/button'
import type { InvestmentScope } from '../investment-state'
import type { GraphInput, GraphNode, GraphEdge, GraphView } from './input'
import { useGraphLabels, type Labels } from './labels'
import {
  initialSelection,
  passageKey,
  project,
  refKey,
  type Projection,
  type Selection
} from './projection'
import { groupName, pageSize, Pager, recordName, Relations } from './Relations'

export function KnowledgeGraph({
  scope,
  view,
  enabled,
  input
}: {
  scope: InvestmentScope
  view: GraphView
  enabled: boolean
  input?: GraphInput | null
}) {
  if (!enabled || !input) {
    return null
  }
  return <GrantedGraph scope={scope} view={view} input={input} />
}

function GrantedGraph({
  scope,
  view,
  input
}: {
  scope: InvestmentScope
  view: GraphView
  input: GraphInput
}) {
  const labels = useGraphLabels()
  const { signal } = input
  const revoked = useSyncExternalStore(
    (notify) => {
      signal.addEventListener('abort', notify)
      return () => signal.removeEventListener('abort', notify)
    },
    () => signal.aborted,
    () => true
  )
  const graph = useMemo(
    () => (revoked ? null : project(scope, view, input)),
    [input, scope, view, revoked]
  )
  if (!graph || !graph.nodes.size) {
    return (
      <p role="status" className="text-settings-detail text-muted-foreground">
        {graph ? labels.empty : labels.unavailable}
      </p>
    )
  }
  return <Explorer key={graph.key} graph={graph} labels={labels} />
}

function Explorer({ graph, labels }: { graph: Projection; labels: Labels }) {
  const [picked, setSelection] = useState<Selection | null>(null)
  const selection = picked ?? initialSelection(graph)
  const [list, setList] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const { zoom, node, edge } = selection
  const current = graph.nodes.get(node)
  const group = graph.membership.get(node)
  const record = edge ? graph.edges.get(edge) : current
  function select(next: Selection) {
    setSelection(next)
    heading.current?.focus()
  }
  const summary = zoom === 'overview'
  return (
    <section
      className="@container min-w-0 space-y-3 border-t pt-3 wrap-anywhere"
      aria-label={labels.graph}
      onKeyDown={(event) => {
        if (plainKey(event) && event.key === 'Escape' && !event.repeat && !summary) {
          event.preventDefault()
          event.stopPropagation()
          select({ node, zoom: zoom === 'evidence' ? 'records' : 'overview' })
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          ref={heading}
          tabIndex={-1}
          className="font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-live="polite"
        >
          {labels[zoom]}
          {summary && ` · ${labels.number(graph.groups.length)} · ${labels.records}`}
          {zoom !== 'evidence' && ` · ${labels.number(graph.nodes.size)}`}
        </h3>
        <p className="text-xs text-muted-foreground">
          {labels.snapshot} · {graph.revision}
        </p>
      </div>
      {!current || !group || !record ? (
        <>
          <p role="status">{labels.missing}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => select(initialSelection(graph))}
          >
            {labels.graph}
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-1">
            {(['overview', 'records', 'evidence'] as const).map((level) => (
              <Button
                key={level}
                type="button"
                variant={zoom === level ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={zoom === level}
                onClick={() => select(zoom === level ? selection : { node, zoom: level })}
              >
                {labels[level]}
              </Button>
            ))}
            {zoom !== 'evidence' && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="ms-auto"
                onClick={() => setList(!list)}
              >
                {list ? labels.graph : labels.list}
              </Button>
            )}
          </div>
          {zoom === 'evidence' ? (
            <Evidence
              key={JSON.stringify([node, edge])}
              labels={labels}
              record={record}
              graph={graph}
            />
          ) : (
            <>
              <Index graph={graph} selection={selection} labels={labels} select={setSelection} />
              <Relations
                key={JSON.stringify([node, zoom])}
                graph={graph}
                selection={selection}
                labels={labels}
                list={list}
                select={select}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}

function plainKey(event: KeyboardEvent): boolean {
  return (
    !event.defaultPrevented &&
    !event.nativeEvent.isComposing &&
    event.nativeEvent.keyCode !== 229 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  )
}

function Index({
  graph,
  selection,
  labels,
  select
}: {
  graph: Projection
  selection: Selection
  labels: Labels
  select: (next: Selection) => void
}) {
  const { node, zoom } = selection
  const group = graph.membership.get(node)!
  const summary = zoom === 'overview'
  const index = summary
    ? graph.groups.indexOf(group)
    : group.members.indexOf(graph.nodes.get(node)!)
  const offset = Math.floor(index / pageSize) * pageSize
  const rows = summary ? graph.groups : group.members
  const current = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(false)
  useLayoutEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false
      current.current?.focus()
    }
  }, [node, zoom])
  function choose(position: number) {
    const row = rows[position]
    const target =
      'members' in row ? (row === group ? graph.nodes.get(node)! : row.members[0]) : row
    select({ node: refKey(target), zoom })
  }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
        {summary ? labels.overview : groupName(group, labels)}
        <Pager labels={labels} offset={offset} size={pageSize} total={rows.length} move={choose} />
      </div>
      <div
        role="group"
        aria-label={labels[zoom]}
        className="grid gap-1 @md:grid-cols-2"
        onKeyDown={(event) => {
          if (!plainKey(event)) {
            return
          }
          const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(
            /\s+/
          ).length
          const keys = new Map([
            ['ArrowDown', columns],
            ['ArrowUp', -columns],
            ['ArrowRight', 1],
            ['ArrowLeft', -1],
            ['Home', 0],
            ['End', 0]
          ])
          const step = keys.get(event.key)
          if (step !== undefined) {
            event.preventDefault()
            event.stopPropagation()
            const target = event.target
            const base = target instanceof HTMLButtonElement ? Number(target.value) : index
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? rows.length - 1
                  : Math.min(rows.length - 1, Math.max(0, base + step))
            if (next === index) {
              current.current?.focus()
            } else {
              moveFocus.current = true
              choose(next)
            }
          }
        }}
      >
        {rows.slice(offset, offset + pageSize).map((row, i) => {
          const active = offset + i === index
          const cluster = 'members' in row
          return (
            <Button
              type="button"
              key={cluster ? row.key : refKey(row)}
              value={offset + i}
              ref={active ? current : undefined}
              variant={active ? 'secondary' : 'ghost-inset'}
              size="sm"
              data-current={active}
              className="h-auto min-h-8 min-w-0 justify-start text-start whitespace-normal wrap-anywhere"
              aria-pressed={active}
              onClick={() => choose(offset + i)}
            >
              <span className="text-xs text-muted-foreground">{labels.number(offset + i + 1)}</span>
              {cluster ? groupName(row, labels) : recordName(row, labels)}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

function Evidence({
  record,
  labels,
  graph
}: {
  record: GraphNode | GraphEdge
  labels: Labels
  graph: Projection
}) {
  const keys = record.citations.map(passageKey)
  const [selected, setSelected] = useState(() => keys[0])
  const offset = selected === undefined ? 0 : keys.indexOf(selected)
  const citation = record.citations[offset]
  const fields = ['author', 'validFrom', 'validUntil', 'publishedAt', 'recordedAt'] as const
  return (
    <article className="space-y-2">
      <h4 className="font-medium">{recordName(record, labels)}</h4>
      {'from' in record && (
        <p>
          {graph.nodes.get(refKey(record.from))?.label} →{' '}
          {graph.nodes.get(refKey(record.to))?.label}
        </p>
      )}
      <dl>
        {fields.map(
          (field) =>
            record[field] && (
              <div key={field} className="flex flex-wrap gap-2">
                <dt className="text-muted-foreground">{labels[field]}</dt>
                <dd>{record[field]}</dd>
              </div>
            )
        )}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h5>
          {labels.sources} · {labels.number(record.citations.length)}
        </h5>
        {offset >= 0 && (
          <Pager
            labels={labels}
            offset={offset}
            size={1}
            total={record.citations.length}
            move={(position) => setSelected(keys[position])}
          />
        )}
      </div>
      {offset < 0 && (
        <div role="status">
          {labels.missing}
          {keys.length > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(keys[0])}>
              {labels.sources}
            </Button>
          )}
        </div>
      )}
      {citation && (
        <blockquote className="space-y-1 border-l-2 pl-3">
          {citation.provenance && <p className="font-medium">{labels.userEvidence}</p>}
          <p className="whitespace-pre-wrap">
            <bdi>{citation.excerpt}</bdi>
          </p>
          {citation.provenance && (
            <div className="text-xs">
              <p>
                {labels.userUnit} · <bdi>{citation.provenance.unit}</bdi>
              </p>
              <p>
                {labels.userMeasurement} · <bdi>{citation.provenance.measurement}</bdi>
              </p>
              <p>
                {labels.userTitle} · <bdi>{citation.source}</bdi>
              </p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {!citation.provenance && (
              <>
                {citation.source} · {citation.object} ·{' '}
              </>
            )}
            {citation.revision} · {citation.location}
          </p>
        </blockquote>
      )}
    </article>
  )
}
