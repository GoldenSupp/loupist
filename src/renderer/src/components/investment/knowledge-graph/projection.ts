import { workspaceKey, type Citation, type InvestmentScope } from '../investment-state'
import type { GraphEdge, GraphInput, GraphNode, GraphRecord, GraphRef, GraphView } from './input'

export function refKey({ id, revision }: GraphRef): string {
  return JSON.stringify([id, revision])
}

export function passageKey(c: Citation): string {
  return JSON.stringify([c.sourceId, c.objectId, c.revision, c.location])
}

function citationKey(c: Citation): string {
  return JSON.stringify([passageKey(c), c.source, c.object, c.excerpt, c.provenance])
}

function visible<T extends GraphRecord>(
  records: readonly T[],
  grants: readonly GraphRef[],
  citations: Set<string>
): Map<string, T> {
  const allowed = new Map<string, string | null>()
  for (const { id, revision } of grants) {
    allowed.set(id, allowed.has(id) && allowed.get(id) !== revision ? null : revision)
  }
  const seen = new Set<string>()
  const result = new Map<string, T>()
  for (const record of records) {
    const key = refKey(record)
    if (allowed.get(record.id) !== record.revision) {
      continue
    }
    if (seen.has(key)) {
      result.delete(key)
      continue
    }
    seen.add(key)
    if (
      record.id.trim() &&
      record.revision.trim() &&
      record.label.trim() &&
      (record.state === 'active' || record.state === 'corrected') &&
      record.citations.every((c) => citations.has(citationKey(c))) &&
      new Set(record.citations.map(passageKey)).size === record.citations.length
    ) {
      result.set(key, record)
    }
  }
  return result
}

export type Cluster = {
  key: string
  label?: string
  members: GraphNode[]
}

export type Projection = {
  key: string
  revision: string
  nodes: Map<string, GraphNode>
  edges: Map<string, GraphEdge>
  groups: Cluster[]
  membership: Map<string, Cluster>
}

export function project(
  scope: InvestmentScope,
  view: GraphView,
  input: GraphInput
): Projection | null {
  const { current, snapshot, revision, signal } = input
  if (
    signal.aborted ||
    snapshot.schemaVersion !== 1 ||
    !revision.trim() ||
    snapshot.revision !== revision ||
    !scope.viewer.trim() ||
    !scope.host.trim() ||
    !scope.owner.trim() ||
    !scope.workspace.trim() ||
    !current.epoch.trim() ||
    !current.sessionId.trim() ||
    workspaceKey(scope) !== workspaceKey(current) ||
    workspaceKey(current) !== workspaceKey(snapshot.scope) ||
    current.view !== view ||
    snapshot.scope.view !== view ||
    current.sessionId !== snapshot.scope.sessionId ||
    current.epoch !== snapshot.scope.epoch
  ) {
    return null
  }
  const citations = new Set(input.citations.map(citationKey))
  const nodes = visible(snapshot.nodes, input.nodes, citations)
  const edges = visible(snapshot.edges, input.edges, citations)
  for (const [key, edge] of edges) {
    if (!nodes.has(refKey(edge.from)) || !nodes.has(refKey(edge.to))) {
      edges.delete(key)
    }
  }

  const groups = new Map<string, Cluster>()
  const membership = new Map<string, Cluster>()
  let ungrouped = 0
  for (const [id, node] of nodes) {
    const key = node.group
      ? JSON.stringify(['group', node.group.id])
      : JSON.stringify(['range', Math.floor(ungrouped++ / 12)])
    let group = groups.get(key)
    if (!group) {
      group = { key, label: node.group?.label, members: [] }
      groups.set(key, group)
    }
    group.members.push(node)
    membership.set(id, group)
  }
  return {
    key: JSON.stringify([workspaceKey(scope), view, current.sessionId, current.epoch]),
    revision,
    nodes,
    edges,
    membership,
    groups: Array.from(groups.values())
  }
}

export type Zoom = 'overview' | 'records' | 'evidence'
export type Selection = { zoom: Zoom; node: string; edge?: string }

export function initialSelection(graph: Projection): Selection {
  const first = graph.nodes.keys().next().value
  return { zoom: graph.nodes.size >= 120 ? 'overview' : 'records', node: first ?? '' }
}

export type Branch = {
  node: GraphNode
  edge: GraphEdge
  direction: 'inbound' | 'outbound'
  count: number
}

export function branches(graph: Projection, selection: Selection): Branch[] {
  const group = graph.membership.get(selection.node)
  if (!group) {
    return []
  }
  const overview = selection.zoom === 'overview'
  const result = new Map<string, Branch>()
  for (const [id, edge] of graph.edges) {
    const from = refKey(edge.from)
    const to = refKey(edge.to)
    const outgoing = overview ? graph.membership.get(from) === group : from === selection.node
    if (!outgoing && !(overview ? graph.membership.get(to) === group : to === selection.node)) {
      continue
    }
    const other = outgoing ? to : from
    const direction = outgoing ? 'outbound' : 'inbound'
    const key = overview ? JSON.stringify([direction, graph.membership.get(other)?.key]) : id
    const previous = result.get(key)
    if (previous) {
      previous.count++
    } else {
      result.set(key, { node: graph.nodes.get(other)!, edge, direction, count: 1 })
    }
  }
  return Array.from(result.values())
}
