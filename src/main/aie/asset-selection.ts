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
