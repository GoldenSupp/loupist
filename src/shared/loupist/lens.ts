import type { WorldHit, WorldPage, WorldQuery } from './world-query'

type Delivery = { alertsVersion: number; briefsVersion: number }

export type LensRequest =
  | { action: 'read' }
  | { action: 'follow'; entity: string; revision: string; counter: string }
  | { action: 'watch'; computation: string }
  | { action: 'stop'; id: string }
  | { action: 'dismiss'; delivery: Delivery }
  | { action: 'sleep'; armed: boolean; allocation?: number }

export type LensFinding = {
  id: string
  label: string
  requires: string[]
  state: 'supported' | 'contradicted' | 'unmet' | 'blocked'
  userEdited: boolean
  revisions: string[]
  values: string[]
}
export type LensDesk = {
  findings: LensFinding[]
  watches: { id: string; label: string; unavailable?: boolean }[]
  alerts: LensFinding[]
  drafts: LensFinding[][]
  delivery?: Delivery
  hiddenUpdates: boolean
  refreshFailed: boolean
  armed: boolean
  runs: number
  allocation: number
}

export type Figure = WorldHit & { observation: NonNullable<WorldHit['observation']> }
export const isFigure = (hit: WorldHit): hit is Figure => !!hit.observation?.complete
export function adjusted({ metric, basis }: Figure['observation']['measurement']) {
  return (
    /^(adjusted|non-gaap):/.test(metric) ||
    /non[-_ ]?gaap|adjusted|조정|調整後|调整后|ajustado|bereinigt|ajusté/i.test(basis)
  )
}

export function dimensions(hit: Figure) {
  const { metric, startUs, endUs, measurementScope, basis, unit, denomination } =
    hit.observation.measurement
  return JSON.stringify([
    metric,
    startUs,
    endUs,
    measurementScope,
    basis,
    hit.citation.cell?.shareClass ?? null,
    unit,
    denomination
  ])
}

export function compareFigures(peers: string[], hits: WorldHit[]) {
  const ids = new Set(peers)
  if (ids.size !== peers.length || ids.size < 2 || ids.size > 8) {
    throw new Error('invalid_peers')
  }
  const rows = new Map<string, Map<string, Figure[]>>()
  const seen = new Set<string>()
  for (const hit of hits) {
    if (!ids.has(hit.fromId) || !isFigure(hit) || seen.has(hit.revisionId)) {
      continue
    }
    seen.add(hit.revisionId)
    const key = dimensions(hit)
    const row = rows.get(key) ?? new Map<string, Figure[]>()
    const witnesses = row.get(hit.fromId) ?? []
    witnesses.push(hit)
    row.set(hit.fromId, witnesses)
    rows.set(key, row)
  }
  return [...rows]
    .filter(([, row]) => row.size >= 2)
    .map(([key, row]) => {
      const first = [...row.values()][0][0]
      return {
        key,
        first,
        adjusted: adjusted(first.observation.measurement),
        cells: peers.map((id) => row.get(id) ?? [])
      }
    })
}

// Pin every page and peer to the same committed cut, including conflicting witnesses.
export async function readFigures(
  query: (request: WorldQuery) => Promise<WorldPage>,
  entities: string[]
) {
  const hits: Figure[] = []
  let generation: number | undefined
  const [from, ...others] = entities
  for (const to of others.length ? others : [undefined]) {
    let cursor: number | undefined
    do {
      const page: WorldPage = await query({
        mode: to ? 'compare' : 'neighborhood',
        from,
        to,
        limit: 150,
        generation,
        cursor
      })
      if (generation !== undefined && generation !== page.generation) {
        throw new Error('stale')
      }
      generation = page.generation
      hits.push(...page.hits.filter(isFigure))
      cursor = page.cursor ?? undefined
      if (hits.length > 32768 || (cursor ?? 0) > 32768) {
        throw new Error('too_many_figures')
      }
    } while (cursor !== undefined)
  }
  return { hits, generation: generation! }
}
