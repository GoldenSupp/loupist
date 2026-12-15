import { parseComparison, reviewedQuantity } from '../../../shared/lens-perspective'
import { key, requireThat } from '../contract'
import type { LensDefinition, Ref, Reviewed } from '../graph/publication'
import { KnowledgeFailure } from '../knowledge-boundary'
import type { LensInput } from '../lens/lens'
import type { RecordHead, Visible } from './history'

// A published graph fact can cite at most 16 sources, including its own reading.
const MAX_LENS_SOURCES = 16

export const decimalOrigin = {
  origin: 'user-entered',
  unitBasis: 'user-declared-literal'
} as const

function eligible({ revision }: RecordHead) {
  const { source, start, end, lens } = revision
  return lens && reviewedQuantity(source, start, end, lens.unit)
}

export function checkParents(
  ids: string[],
  records: Map<string, RecordHead>,
  previous?: string,
  historical = false
) {
  const replaced = previous ? records.get(previous)?.root : undefined
  const checked = new Set<string>()
  const pending = [...ids]
  while (pending.length) {
    const id = pending.pop()!
    if (checked.has(id)) {
      continue
    }
    const row = records.get(id)
    requireThat(
      row &&
        row.root !== replaced &&
        row.revision.available &&
        (historical || eligible(row)) &&
        row.revision.lens?.when === 'supported',
      'stale'
    )
    checked.add(id)
    if (!historical && checked.size >= MAX_LENS_SOURCES) {
      throw new KnowledgeFailure('unsupported')
    }
    pending.push(...row.revision.lens.requires)
  }
}

export function lensPublication(
  data: Reviewed,
  visible: Map<string, Visible>,
  author: string,
  generation: number,
  config: { scopeEpoch: string; configRevision: string }
) {
  const computations: LensInput['computations'] = []
  const readings: LensInput['readings'] = []
  const adopted: LensDefinition['adopted'] = []
  const parents = new Map<string, { id: string; citations: Ref[] }>()
  const sequence = String(generation)
  // An earlier exact parent must still exist. Never follow a correction without new approval.
  for (const [root, { seq, row }] of [...visible].sort((a, b) => a[1].seq - b[1].seq)) {
    const lens = row?.revision.lens
    const inherited = new Set(lens?.requires.flatMap((id) => parents.get(id)?.citations ?? []))
    const blocked =
      !row ||
      !lens ||
      !eligible(row) ||
      lens.requires.some((id) => !parents.has(id)) ||
      inherited.size >= MAX_LENS_SOURCES
    const ref = (part: string) => ({
      id: key('lens.record', root, part),
      revision: String(blocked ? generation : seq)
    })
    const from = ref('from')
    const to = ref('to')
    const edge = ref('relation')
    const citation = ref('citation')
    if (blocked) {
      data.nodes.push({ key: from, value: null }, { key: to, value: null })
      data.edges.push({ key: edge, value: null })
      data.citations.push({ key: citation, value: null })
      continue
    }
    const { revision } = row
    const { binding, grantEpoch, ...pin } = row.pin
    const { measurement, unit, when } = lens
    const stream = key('lens.measurement', root, measurement, unit)
    const id = key('lens.computation', root)
    const support = parseComparison(lens.support)
    const counter = lens.counter && parseComparison(lens.counter)
    requireThat(support && (!lens.counter || counter), 'invalid')
    const requires = lens.requires.map((parent) => {
      const ancestor = parents.get(parent)
      requireThat(ancestor, 'stale')
      return ancestor.id
    })
    const sources = [citation, ...inherited]
    if (when === 'supported') {
      parents.set(revision.revisionId, { id, citations: sources })
    }
    computations.push({
      id,
      requires,
      support: [{ stream, test: support }],
      ...(revision.previousRevisionId ? { userEdit: { revision: seq, text: revision.title } } : {}),
      counter: counter ? [{ stream, test: counter }] : []
    })
    const provenance = { ...(row.provenance ?? decimalOrigin), measurement, unit }
    readings.push({
      provenance,
      stream,
      revision: seq,
      value: revision.source.slice(revision.start, revision.end),
      citation: pin,
      citationRef: { id: citation.id, revision: seq },
      node: { id: from.id, revision: seq },
      edge: {
        id: edge.id,
        revision: seq,
        from: { id: from.id, revision: seq },
        to: { id: to.id, revision: seq }
      }
    })
    data.citations.push({
      key: citation,
      value: {
        pin,
        source: revision.title,
        object: `${measurement} · ${unit}`,
        evidence: {
          kind: 'userDecimal',
          binding,
          grantEpoch,
          provenance,
          stream,
          revision: String(seq)
        }
      }
    })
    const fact = (label: string) => ({
      label,
      author,
      citations: sources,
      recordedAt: revision.recordedAt,
      publishedAt: revision.recordedAt,
      state: revision.previousRevisionId ? ('corrected' as const) : ('active' as const)
    })
    data.nodes.push(
      { key: from, value: fact(revision.from) },
      { key: to, value: fact(revision.to) }
    )
    data.edges.push({ key: edge, value: { ...fact(revision.relation), from, to } })
    data.query.seeds.push(from)
    for (const node of [from, to]) {
      adopted.push({ node, computation: id, when })
    }
  }
  if (!adopted.length) {
    return {}
  }
  const head = {
    schema: 1 as const,
    scope: data.head.identity,
    publishedRevision: generation,
    definitionRevision: generation,
    fingerprint: key('lens.perspective', computations, adopted),
    seq: generation
  }
  data.lens = { snapshot: true, generation, input: { head, computations, readings }, adopted }
  return { publication: data, verified: { ...config, sequence } }
}
