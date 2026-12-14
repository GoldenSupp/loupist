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

const aliases = new Map([
  ['BBG000BCY2S8', '삼성전자'],
  ['BBG000BG4Q36', '삼성전자우'],
  ['BBG000GQVT51', 'SK하이닉스'],
  ['BBG000PF9ZK9', '네이버'],
  ['BBG000C3SL93', '카카오'],
  ['BBG000BCVDK5', '현대차'],
  ['BBG000BCL1T3', '기아'],
  ['BBG00ZN6CKP8', 'LG에너지솔루션'],
  ['BBG0060N9DS7', '삼성바이오로직스'],
  ['BBG000F7P1Y0', '셀트리온'],
  ['BBG000BDVH79', '포스코홀딩스'],
  ['BBG000BCY0Q4', '삼성SDI'],
  ['BBG000HPD1L5', 'LG화학'],
  ['BBG000D5PS68', '삼성물산'],
  ['BBG000MND269', 'LG전자'],
  ['BBG000GRLPS3', '한미반도체'],
  ['BBG000BLLVM4', '한화에어로스페이스'],
  ['BBG00CGP9WC7', '레인보우로보틱스'],
  ['BBG007H0XZW6', '알테오젠'],
  ['BBG000BPH459', '마이크로소프트'],
  ['BBG000BD8ZK0', 'TSMC'],
  ['BBG000B9XRY4', '애플'],
  ['BBG000BBJQV0', '엔비디아'],
  ['KKG000000M81', '비트코인']
])

/** Returns the localized Korean display name for a seeded asset identifier, when available. */
export function koreanAliasForFigi(figi: string): string | undefined {
  return aliases.get(figi)
}

const catalog = seed.map(
  ([
    figi,
    name,
    ticker,
    exchCode,
    marketSector,
    securityType,
    compositeFIGI,
    shareClassFIGI,
    retrievedAt
  ]) => {
    const asset: CatalogAsset = Object.freeze({
      figi,
      name,
      ticker,
      exchCode,
      marketSector,
      securityType,
      compositeFIGI,
      shareClassFIGI,
      retrievedAt
    })
    return { asset, name: name.toUpperCase(), alias: aliases.get(figi) }
  }
)

/** Related FIGIs find candidates without changing the level of the returned provider record. */
export function searchAssetCatalog(query: string, limit = 20): readonly CatalogAsset[] {
  const term = query.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase()
  if (!term || !Number.isFinite(limit) || limit < 1) {
    return []
  }
  const count = Math.min(50, Math.floor(limit))
  const aliasTerm = term.replaceAll(' ', '')
  const identifiers: CatalogAsset[] = []
  const exact: CatalogAsset[] = []
  const prefixes: CatalogAsset[] = []
  const contains: CatalogAsset[] = []
  for (const { asset, name, alias } of catalog) {
    const { figi, compositeFIGI, shareClassFIGI, ticker, exchCode } = asset
    if (
      term === figi ||
      term === compositeFIGI ||
      term === shareClassFIGI ||
      term === ticker ||
      (exchCode && term === `${ticker} ${exchCode}`)
    ) {
      identifiers.push(asset)
    } else if (name === term || alias === aliasTerm) {
      exact.push(asset)
    } else if (ticker.startsWith(term) || name.startsWith(term) || alias?.startsWith(aliasTerm)) {
      prefixes.push(asset)
    } else if (name.includes(term) || alias?.includes(aliasTerm)) {
      contains.push(asset)
    }
  }
  const matches = identifiers.length ? identifiers : [...exact, ...prefixes, ...contains]
  return matches.slice(0, count)
}
