export type AssetSelection = Readonly<{
  source: 'openfigi' | 'user' | 'mcp'
  id: string
  revision: string
  scope: string
  name: string
  ticker: string | null
  market: string | null
  unit: string | null
  currency: string | null
  stale: boolean
}>

// A selection describes one reviewed snapshot. Only the issuing host can authorize reuse.
export function sameAssetSelection(a: AssetSelection, b: AssetSelection) {
  return (
    a.source === b.source &&
    a.id === b.id &&
    a.scope === b.scope &&
    a.revision === b.revision &&
    a.stale === b.stale &&
    a.name === b.name &&
    a.ticker === b.ticker &&
    a.market === b.market &&
    a.unit === b.unit &&
    a.currency === b.currency
  )
}
