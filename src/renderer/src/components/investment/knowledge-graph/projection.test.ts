import { expect, it } from 'vitest'
import type { GraphInput, GraphNode, GraphScope } from './input'
import { branches, initialSelection, project, refKey } from './projection'

const scope: GraphScope = {
  viewer: 'viewer',
  host: 'ssh:remote',
  kind: 'project',
  owner: 'folder',
  workspace: 'work',
  instance: '1',
  view: 'world',
  sessionId: 'read-session',
  epoch: '4'
}
const citation = {
  sourceId: 'source',
  objectId: 'object',
  revision: '3',
  location: 'p. 2',
  source: 'Notes',
  object: 'Entry',
  excerpt: 'Original'
}
const first: GraphNode = {
  id: 'one',
  revision: '2',
  label: 'Same',
  state: 'corrected',
  citations: [citation],
  group: { id: 'a', label: 'Group' }
}
const second: GraphNode = { ...first, id: 'two', group: { id: 'b', label: 'Group' } }
const link = { ...first, id: 'edge', label: 'disputes', from: first, to: second }
const snapshot = {
  schemaVersion: 1 as const,
  scope,
  revision: '5',
  nodes: [first, second],
  edges: [link]
}
const input: GraphInput = {
  snapshot,
  current: scope,
  signal: new AbortController().signal,
  revision: '5',
  nodes: [first, second],
  edges: [link],
  citations: [citation]
}

it('counts only approved records and edges with both exact revisions, including in summaries', () => {
  const nodes = Array.from({ length: 118 }, (_, i) => ({ ...second, id: String(i) }))
  const edge = { ...link, id: 'other', to: nodes[0] }
  const read = {
    ...input,
    snapshot: { ...snapshot, nodes: [first, second, ...nodes], edges: [link, edge] },
    edges: [link, edge]
  }
  const visible = project(scope, 'world', read)!
  expect(initialSelection(visible).zoom).toBe('records')
  expect(visible.groups.map((group) => group.members.length)).toEqual([1, 1])
  expect(branches(visible, { zoom: 'overview', node: refKey(first) }).map((b) => b.count)).toEqual([
    1
  ])
  const all = project(scope, 'world', { ...read, nodes: read.snapshot.nodes })!
  expect(initialSelection(all).zoom).toBe('overview')
  expect(branches(all, initialSelection(all)).map((b) => b.count)).toEqual([2])
  expect(branches(all, { zoom: 'records', node: refKey(second) }).map((b) => b.direction)).toEqual([
    'inbound'
  ])
  expect(
    project(scope, 'world', { ...read, nodes: read.snapshot.nodes.slice(1) })!.edges.size
  ).toBe(0)
})

it('rejects conflicting head revisions and drops stale edges, withdrawn and ambiguous records', () => {
  const replacement = { ...first, revision: '3' }
  const ambiguous = { ...input, nodes: [first, second, replacement] }
  const graph = project(scope, 'world', input)!
  expect(
    project(scope, 'world', { ...ambiguous, snapshot: { ...snapshot, nodes: ambiguous.nodes } })!
      .nodes.size
  ).toBe(1)
  expect(Array.from(graph.nodes.keys())).toEqual(['["one","2"]', '["two","2"]'])
  for (const nodes of [
    [replacement, second],
    [{ ...first, state: 'withdrawn' as const }, second],
    [first, first, second]
  ]) {
    const next = project(scope, 'world', { ...input, nodes, snapshot: { ...snapshot, nodes } })!
    expect(next.nodes.has(refKey(first))).toBe(false)
    expect(next.edges.size).toBe(0)
  }
  expect(graph.nodes.get(refKey(first))?.citations[0].excerpt).toBe('Original')
  expect(project(scope, 'world', { ...input, edges: [] })!.edges.size).toBe(0)
  expect(
    project(scope, 'world', { ...input, citations: [{ ...citation, location: 'p. 1' }] })!.nodes
      .size
  ).toBe(0)
})

it('fails closed across the grant, publication, schema and viewer boundaries', () => {
  const controller = new AbortController()
  const read = { ...input, signal: controller.signal }
  expect(project(scope, 'world', read)?.nodes.size).toBe(2)
  for (const change of [
    { viewer: 'other' },
    { instance: '2' },
    { host: 'local' as const },
    { workspace: 'new' },
    { owner: 'other' },
    { kind: 'bot' as const },
    { sessionId: 'next' },
    { epoch: '5' }
  ]) {
    expect(project(scope, 'world', { ...read, current: { ...scope, ...change } })).toBeNull()
  }
  expect(project(scope, 'lens', read)).toBeNull()
  expect(project(scope, 'world', { ...read, revision: '6' })).toBeNull()
  const future = { ...snapshot }
  Object.defineProperty(future, 'schemaVersion', { value: 2 })
  expect(future.schemaVersion).toBe(2)
  expect(project(scope, 'world', { ...read, snapshot: future })).toBeNull()
  controller.abort()
  expect(project(scope, 'world', read)).toBeNull()
})
