import type { AssetSelection } from '../../shared/asset-selection'
import type { CatalogAsset } from '../../shared/asset-catalog'
import type { WatchEntry } from '../../shared/desktop-assets'
import type { SavedAsset } from './asset-watchlist'

export type Choice = {
  query: string
  reference: NonNullable<SavedAsset['reference']>
  stale: boolean
  origin?: string
}

export function savedSelection(
  scope: string,
  reference: Choice['reference'],
  candidate: CatalogAsset,
  currency: string,
  stale: boolean
): AssetSelection {
  return {
    source: 'openfigi',
    id: reference.figi,
    revision: reference.digest,
    scope,
    name: candidate.name,
    ticker: candidate.ticker,
    market: candidate.exchCode,
    unit: null,
    currency: currency.trim() || null,
    stale
  }
}

export function choiceForReuse(
  entries: WatchEntry[],
  request: { id: string; revision: string }
): Choice | null {
  const row = entries.find((entry) => entry.id === request.id)
  const selection = row?.selection
  if (
    !row ||
    row.status !== 'current' ||
    selection?.source !== 'openfigi' ||
    selection.stale ||
    selection.revision !== request.revision
  ) {
    return null
  }
  return {
    origin: row.id,
    query: row.asset.name.trim(),
    reference: { figi: selection.id, digest: selection.revision },
    stale: false
  }
}

export async function presentWatchEntry(
  scope: string,
  { id, entry, reference }: SavedAsset,
  evidence: (figi: string) => Promise<
    | {
        candidate: CatalogAsset
        stale: boolean
        refreshDue?: boolean
        reference: Choice['reference']
      }
    | undefined
  >
): Promise<WatchEntry> {
  if (!reference) {
    return { id, asset: entry, status: 'manual' }
  }
  const match = await evidence(reference.figi).catch(() => undefined)
  if (!match) {
    return { id, asset: entry, status: 'missing' }
  }
  if (match.reference.digest !== reference.digest) {
    return { id, asset: entry, status: 'changed' }
  }
  return {
    id,
    asset: { ...entry, candidate: match.candidate },
    selection: savedSelection(scope, reference, match.candidate, entry.currency, match.stale),
    refreshDue: match.refreshDue,
    status: match.stale ? 'stale' : 'current'
  }
}
