import type { Figure, LensFinding } from '../../../shared/loupist/lens'
import { parseComparison } from '../../../shared/lens-perspective'
import { key } from '../contract'
import { evaluateLens, matchesTest, type LensInput } from './lens'

export function observationIdea(
  id: string,
  label: string,
  counter: string,
  witnesses: Figure[]
): LensFinding {
  const test = parseComparison(counter)
  const contradicted = witnesses.some(
    (hit) => hit.contested || (test && matchesTest(test, hit.observation.value.value))
  )
  return {
    id,
    label,
    requires: [],
    userEdited: false,
    state: !test || !witnesses.length ? 'blocked' : contradicted ? 'contradicted' : 'supported',
    revisions: witnesses.map((hit) => hit.revisionId),
    values: witnesses.map((hit) => hit.observation.value.value)
  }
}

export function evaluatedIdeas(input: LensInput, signal: AbortSignal): LensFinding[] {
  const cut = evaluateLens({ signal, current: () => input }, input.head)
  if (!cut) {
    throw new Error('denied')
  }
  const values = new Map(input.readings.map((r) => [r.stream, String(r.value)]))
  const results = new Map<string, LensFinding>()
  for (const { id, state, evidence, requires, edited } of cut.findings.values()) {
    const p = evidence[0]?.provenance
    const dependencies = requires.map((parent) => results.get(parent)!)
    const sources = new Map<string, string>()
    for (const parent of dependencies) {
      parent.revisions.forEach((revision, i) => sources.set(revision, parent.values[i]))
    }
    for (const reading of evidence) {
      sources.set(reading.citation.object.revision, values.get(reading.stream)!)
    }
    results.set(id, {
      id,
      label: p ? [p.measurement, p.unit].join(' · ') : id,
      state,
      requires,
      userEdited: edited,
      revisions: [...sources.keys()],
      values: [...sources.values()]
    })
  }
  return [...results.values()]
}

export type WatchCursor = { seq: number; digest: string; unread?: boolean }
export function watchDigest(finding: LensFinding) {
  return key('lens.watch.change', finding.id, finding.state, finding.revisions)
}

export function ideaWatchChange(
  previous: WatchCursor | undefined,
  seq: number,
  finding: LensFinding
) {
  if (previous && seq <= previous.seq) {
    return
  }
  const digest = watchDigest(finding)
  const alert = previous?.digest !== digest && finding.state === 'contradicted'
  const unread = previous?.digest === digest ? previous.unread : alert
  return { cursor: { seq, digest, unread }, alert }
}
