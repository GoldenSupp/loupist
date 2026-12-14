import { seed } from './seed.generated'

export type CatalogAsset = Readonly<{
  figi: string
  name: string
  ticker: string
  exchCode: string | null
  marketSector: string
  securityType: string
  compositeFIGI: string | null
  shareClassFIGI: string | null
  retrievedAt: string
}>

export function koreanAliasForFigi(_figi: string): string | undefined {
  return undefined
}

export function searchAssetCatalog(
  query: string,
  limit = 20,
  candidates = seed
): readonly CatalogAsset[] {
  const normalize = (text: string) =>
    text.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleUpperCase()
  const term = normalize(query)
  if (!term || !Number.isFinite(limit) || limit < 1) {
    return []
  }
  const exact = candidates.filter(({ figi, compositeFIGI, shareClassFIGI, ticker, exchCode }) =>
    [figi, compositeFIGI, shareClassFIGI, ticker, exchCode && `${ticker} ${exchCode}`].some(
      (value) => value && normalize(value) === term
    )
  )
  const matches = exact.length
    ? exact
    : candidates.filter(
        (asset) => normalize(asset.name).includes(term) || normalize(asset.ticker).startsWith(term)
      )
  return matches.slice(0, Math.min(limit, 50))
}
