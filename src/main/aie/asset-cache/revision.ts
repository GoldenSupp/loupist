import { validateJob, type AssetCandidate, type NormalizedQuery } from './openfigi'
import type { Stored } from './store'

export const freshMs = 24 * 60 * 60 * 1000
// A bundled identity remains usable offline. Age schedules a refresh without revoking it.
export function catalogFreshness(asOf: number, now: number) {
  const expiresAt = asOf + freshMs
  return { expiresAt, refreshDue: now >= expiresAt, stale: now < asOf }
}

export const missMs = 5 * 60 * 1000

export type AssetRevision = {
  revision: number
  asOf: number
  expiresAt: number
  kind: Stored['kind']
  candidates: readonly AssetCandidate[]
  partial: boolean
}

export function revision(q: NormalizedQuery, row: Stored): AssetRevision {
  const { kind, at, until, revision } = row
  const result = row.raw === null ? null : validateJob(q, JSON.parse(row.raw))
  if (
    (kind !== 'invalidated' && result?.kind !== kind) ||
    (result?.kind === 'candidates' && result.damaged)
  ) {
    throw new Error('Corrupt asset cache entry')
  }
  return {
    revision,
    asOf: at,
    expiresAt: until,
    kind,
    candidates: result?.kind === 'candidates' ? result.candidates : [],
    partial: result?.kind === 'candidates' && result.partial
  }
}
