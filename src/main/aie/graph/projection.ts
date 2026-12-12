import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { key, requireThat } from '../contract'
import { adoptedNodes } from './evaluate'
import { excerpt } from './typed'
import { freeze, type Edition, type Ref } from './publication'
import { refKey, type WorldResult } from './world'
import type { GraphPacket, PublicCitation } from './desktop'

function index<T extends { key: Ref }>(rows: T[]) {
  const result = new Map(rows.map((row) => [refKey(row.key), row]))
  requireThat(result.size === rows.length, 'conflict')
  return result
}

export function project(
  edition: Edition,
  result: WorldResult,
  epoch: string,
  signal: AbortSignal
): GraphPacket {
  const { data, revision } = edition
  const { scope } = data
  const current = { ...scope, epoch }
  const source = index(data.citations)
  const nodes = index(data.nodes)
  const edges = index(data.edges)
  const found = index(result.citations)
  const witnesses = new Map<string, PublicCitation>()
  const unique = new Set<string>()
  const domain = key('graph.view', scope)
  const publicRef = (kind: 'node' | 'edge', ref: Ref) => ({
    id: key('graph.ref', domain, kind, ref.id),
    revision: ref.revision
  })
  for (const [id, { pin, selected }] of found) {
    const published = source.get(id)?.value
    requireThat(
      published &&
        same(published.pin, pin) &&
        selected.isWellFormed() &&
        Buffer.byteLength(selected) === pin.selection.end - pin.selection.start &&
        createHash('sha256').update(selected).digest('hex') === pin.selectedDigest,
      'denied'
    )
    const { sourceId, objectId, revision, representation } = pin.object
    const display = excerpt(published, selected)
    const location = key('graph.selection', domain, representation, display.selection)
    const passage = JSON.stringify([sourceId, objectId, revision, location])
    requireThat(!unique.has(passage), 'conflict')
    unique.add(passage)
    witnesses.set(id, {
      sourceId: key('graph.source', domain, sourceId),
      objectId: key('graph.object', domain, sourceId, objectId),
      revision,
      location,
      source: published.source,
      object: published.object,
      excerpt: display.text,
      ...(published.evidence.kind === 'userDecimal'
        ? { provenance: published.evidence.provenance }
        : {})
    })
  }
  const used = new Map<string, PublicCitation>()
  function citations(refs: Ref[]) {
    const ids = refs.map(refKey)
    requireThat(ids.length > 0 && ids.length === new Set(ids).size, 'denied')
    return ids.map((id) => {
      const value = witnesses.get(id)
      requireThat(value, 'denied')
      used.set(id, value)
      return value
    })
  }
  const selected =
    data.scope.view === 'lens' ? adoptedNodes(data, result, signal, witnesses) : undefined
  const groupLabels = new Map<string, string>()
  const visible = new Set<string>()
  const records: GraphPacket['snapshot']['nodes'] = []
  const links: GraphPacket['snapshot']['edges'] = []
  function attribution(author?: string) {
    return author && author !== data.head.identity.principal.viewerId ? { author } : {}
  }
  const currentNodes = index(result.nodes)
  for (const [id, row] of currentNodes) {
    const value = nodes.get(id)?.value
    requireThat(
      value && value.label === row.label && same(value.citations, row.citations),
      'denied'
    )
    if (selected && !selected.has(id)) {
      continue
    }
    const { group, author, ...rest } = value
    if (group) {
      requireThat(
        !groupLabels.has(group.id) || groupLabels.get(group.id) === group.label,
        'conflict'
      )
      groupLabels.set(group.id, group.label)
    }
    visible.add(id)
    records.push({
      ...publicRef('node', row.key),
      ...rest,
      ...attribution(author),
      citations: citations(row.citations),
      ...(group ? { group: { id: key('graph.group', domain, group.id), label: group.label } } : {})
    })
  }
  for (const [id, row] of index(result.edges)) {
    const value = edges.get(id)?.value
    const from = refKey(row.from)
    const to = refKey(row.to)
    requireThat(
      value &&
        value.label === row.label &&
        same(value.citations, row.citations) &&
        same(value.from, row.from) &&
        same(value.to, row.to) &&
        currentNodes.has(from) &&
        currentNodes.has(to),
      'denied'
    )
    if (!visible.has(from) || !visible.has(to)) {
      continue
    }
    const { author, ...rest } = value
    links.push({
      ...publicRef('edge', row.key),
      ...rest,
      ...attribution(author),
      from: publicRef('node', row.from),
      to: publicRef('node', row.to),
      citations: citations(row.citations)
    })
  }
  const refs = ({ id, revision }: Ref) => ({ id, revision })
  requireThat(!signal.aborted, 'denied')
  return freeze({
    current,
    revision,
    nodes: records.map(refs),
    edges: links.map(refs),
    citations: [...used.values()],
    snapshot: { schemaVersion: 1 as const, scope: current, revision, nodes: records, edges: links }
  })
}
