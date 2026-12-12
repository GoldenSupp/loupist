import { isDeepStrictEqual as same } from 'node:util'
import { requireThat } from '../contract'
import { evaluateLens } from '../lens/lens'
import type { Reviewed } from './publication'
import { refKey, type WorldResult } from './world'

// Lens may use only a complete reviewed cut, never a ranked subset or an invisible parent.
export function adoptedNodes(
  data: Reviewed,
  result: WorldResult,
  signal: AbortSignal,
  witnesses: ReadonlyMap<string, { excerpt: string }>
) {
  const lens = data.lens
  requireThat(
    lens &&
      lens.snapshot === true &&
      Number.isSafeInteger(lens.generation) &&
      lens.generation > 0 &&
      !result.truncated &&
      data.scope.view === 'lens',
    'denied'
  )
  for (const group of ['nodes', 'edges', 'citations'] as const) {
    requireThat(
      result[group].length === data[group].filter((row) => row.value !== null).length,
      'denied'
    )
  }
  const { input, adopted } = lens
  requireThat(
    input &&
      same(input.head.scope, data.head.identity) &&
      String(input.head.publishedRevision) === data.head.publication &&
      Array.isArray(adopted) &&
      adopted.length > 0 &&
      adopted.length <= 256,
    'stale'
  )
  const evaluated = evaluateLens({ signal, current: () => input }, input.head)
  requireThat(evaluated && !signal.aborted, 'denied')
  const nodes = new Map(result.nodes.map((row) => [refKey(row.key), row]))
  const edges = new Map(result.edges.map((row) => [refKey(row.key), row]))
  const citations = new Map(result.citations.map((row) => [refKey(row.key), row]))
  const evidence = new Map(data.citations.map((row) => [refKey(row.key), row.value?.evidence]))
  for (const reading of input.readings) {
    const { node, edge, citationRef, citation, stream, revision } = reading
    const witness = evidence.get(refKey(citationRef))
    requireThat(
      ((witness?.kind === 'observation' && !reading.provenance) ||
        (witness?.kind === 'userDecimal' &&
          reading.provenance &&
          same(witness.provenance, reading.provenance))) &&
        witness.stream === stream &&
        witness.revision === String(revision) &&
        witnesses.get(refKey(citationRef))?.excerpt === reading.value &&
        same(citations.get(refKey(citationRef))?.pin, citation) &&
        nodes.get(refKey(node))?.citations.some((ref) => refKey(ref) === refKey(citationRef)),
      'denied'
    )
    if (edge) {
      const match = edges.get(refKey({ id: edge.id, revision: String(edge.revision) }))
      requireThat(
        match &&
          same(match.from, { id: edge.from.id, revision: String(edge.from.revision) }) &&
          same(match.to, { id: edge.to.id, revision: String(edge.to.revision) }) &&
          (same(node, edge.from) || same(node, edge.to)) &&
          match.citations.some(
            (ref) => ref.id === citationRef.id && ref.revision === String(citationRef.revision)
          ),
        'denied'
      )
    }
  }
  const dependencies = new Map<string, Set<string>>()
  for (const finding of evaluated.findings.values()) {
    const all = new Set(finding.evidence.map((item) => refKey(item.citationRef)))
    for (const parent of finding.requires) {
      const upstream = dependencies.get(parent)
      requireThat(upstream, 'denied')
      for (const source of upstream) {
        all.add(source)
      }
    }
    dependencies.set(finding.id, all)
  }
  const seen = new Set<string>()
  const visible = new Set<string>()
  for (const item of adopted) {
    const id = refKey(item.node)
    const finding = evaluated.findings.get(item.computation)
    const required = dependencies.get(item.computation)
    const node = nodes.get(id)
    requireThat(
      node &&
        finding &&
        required &&
        !seen.has(id) &&
        ['supported', 'contradicted', 'unmet'].includes(item.when),
      'denied'
    )
    seen.add(id)
    const sources = new Set(node.citations.map(refKey))
    if (
      finding.state === item.when &&
      !finding.edited &&
      required.size > 0 &&
      [...required].every((source) => sources.has(source))
    ) {
      visible.add(id)
    }
  }
  return visible
}
