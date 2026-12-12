import { catalogMatches, type AssetCandidate, type NormalizedQuery, type Outcome } from './openfigi'
import type { Stored } from './store'
import { freshMs, missMs, revision } from './revision'

export { freshMs, missMs, revision, type AssetRevision } from './revision'

export type CandidateEvidence = Readonly<{
  source: 'catalog' | 'cache' | 'openfigi'
  revision: number | null
  asOf: number
  expiresAt: number
  stale: boolean
  partial: boolean
  candidates: readonly AssetCandidate[]
}>

export type AssetLookup =
  | { status: 'candidates'; evidence: CandidateEvidence }
  | { status: 'miss'; asOf: number; expiresAt: number; lastKnown?: CandidateEvidence }
  | {
      status: 'pending'
      reason:
        | 'uncached'
        | 'offline'
        | 'rate-limit'
        | 'transport'
        | 'invalid-response'
        | 'incomplete-snapshot'
        | 'superseded'
      retryAt?: number
      lastKnown?: CandidateEvidence
    }

async function seed(q: NormalizedQuery, now: number): Promise<CandidateEvidence | undefined> {
  if (q.kind === 'isin' || q.micCode || q.currency || q.includeUnlistedEquities) {
    return
  }
  const { searchAssetCatalog } = await import('../../../shared/asset-catalog')
  const matches = catalogMatches(q, searchAssetCatalog(q.value, 100))
  if (!matches.length) {
    return
  }
  const asOf = Math.min(...matches.map((m) => m.asOf))
  return {
    source: 'catalog',
    revision: null,
    asOf,
    expiresAt: asOf + freshMs,
    stale: now < asOf || now >= asOf + freshMs,
    partial: true,
    candidates: matches.map((m) => m.candidate)
  }
}

export async function localLookup(
  q: NormalizedQuery,
  rows: Stored[],
  now: number,
  evicted: boolean
): Promise<AssetLookup> {
  const current = rows[0] && revision(q, rows[0])
  if (current?.kind === 'invalidated') {
    return { status: 'pending', reason: 'uncached' }
  }
  const positive = current?.kind === 'miss' && rows[1] ? revision(q, rows[1]) : current
  let evidence: CandidateEvidence | undefined
  if (positive?.kind === 'candidates') {
    const { asOf, expiresAt, revision, partial, candidates } = positive
    evidence = {
      source: 'cache',
      revision,
      asOf,
      expiresAt,
      partial,
      candidates,
      stale: now < asOf || now >= expiresAt
    }
  } else if (!current || (current.kind === 'miss' && !rows[1])) {
    evidence = await seed(q, now)
  }
  if (evidence && (evicted || current?.kind === 'miss')) {
    evidence = { ...evidence, stale: true }
  }
  if (current?.kind === 'miss') {
    const { asOf, expiresAt } = current
    if (now >= asOf && now < expiresAt) {
      return { status: 'miss', asOf, expiresAt, lastKnown: evidence }
    }
  }
  return evidence ? { status: 'candidates', evidence } : { status: 'pending', reason: 'uncached' }
}

export function fromProvider(
  result: Outcome,
  at: number,
  revision: number | null,
  lastKnown?: CandidateEvidence
): AssetLookup {
  if (result.kind === 'miss') {
    return {
      status: 'miss',
      asOf: at,
      expiresAt: at + missMs,
      lastKnown: lastKnown && { ...lastKnown, stale: true }
    }
  }
  return {
    status: 'candidates',
    evidence: {
      source: 'openfigi',
      revision,
      asOf: at,
      expiresAt: at + freshMs,
      stale: false,
      partial: result.partial,
      candidates: result.candidates
    }
  }
}
