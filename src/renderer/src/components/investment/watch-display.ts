import {
  koreanAliasForFigi,
  searchAssetCatalog,
  type CatalogAsset
} from '../../../../shared/asset-catalog'

const RAW_FIGI_RE = /^(?:BBG|KKG)[0-9A-Z]{9}$/i

const EXCHANGE_DISPLAY_NAMES: Record<string, string> = {
  KS: 'KRX',
  KQ: 'KOSDAQ',
  US: 'US',
  JP: 'TSE',
  HK: 'HKEX',
  LN: 'LSE',
  GR: 'XETRA',
  FP: 'EPA',
  NA: 'AMS',
  CN: 'TSX',
  AU: 'ASX',
  CH: 'SSE',
  IN: 'NSE',
  BZ: 'B3',
  SW: 'SIX',
  SP: 'SGX',
  SS: 'STO'
}

const PRESERVED_ACRONYMS = new Set([
  'SK',
  'LG',
  'KT',
  'KB',
  'HD',
  'HMM',
  'NAVER',
  'NVIDIA',
  'TSMC',
  'AMD',
  'IBM',
  'ASML',
  'LVMH',
  'DBS',
  'BHP',
  'ETF',
  'ETP',
  'ADR',
  'AI',
  'US',
  'USA',
  'TR',
  'SDI',
  'SDS',
  'KODEX',
  'TIGER',
  'KIWOOM',
  'ORIX',
  'HSBC',
  'SAP',
  'KTB'
])

const TRAILING_LEGAL_SUFFIX_RE =
  /(?:\s+(?:CO\.?\s*LTD\.?|CORP(?:ORATION)?|INC\.?|PLC|LTD\.?|N\.?V\.?|S\.?E\.?|S\.?A\.?))+$/i

export type WatchDisplay = {
  primaryName: string
  ticker: string
  exchange: string
  currency: string
  figi: string
  note: string
  chartSymbol: string
}

/** True when a stored asset name is a bare OpenFIGI/Bloomberg identifier rather than a readable label. */
export function isRawFigi(value: string): boolean {
  return RAW_FIGI_RE.test(value.trim())
}

/** Formats exchange codes into concise investor-facing venue labels (e.g. KS -> KRX). */
export function formatExchangeCode(exchCode: string | null | undefined): string {
  const code = exchCode?.trim().toUpperCase()
  if (!code) {
    return ''
  }
  return EXCHANGE_DISPLAY_NAMES[code] ?? code
}

/** Formats an uppercase catalog security name into clean title case while preserving market acronyms. */
export function formatCatalogCompanyName(rawName: string): string {
  const collapsed = rawName.trim().replace(/\s+/g, ' ')
  if (!collapsed) {
    return ''
  }
  if (/-SP ADR$/i.test(collapsed)) {
    const base = formatCatalogCompanyName(collapsed.replace(/-SP ADR$/i, ''))
    return `${base} (ADR)`
  }
  if (/-PREF$/i.test(collapsed)) {
    const base = formatCatalogCompanyName(collapsed.replace(/-PREF$/i, ''))
    return `${base} (Pref)`
  }
  const withoutSuffix = collapsed.replace(TRAILING_LEGAL_SUFFIX_RE, '').trim() || collapsed
  return withoutSuffix
    .split(' ')
    .map((word) => formatTitleWord(word))
    .join(' ')
}

function formatTitleWord(word: string): string {
  const upper = word.toUpperCase()
  if (PRESERVED_ACRONYMS.has(upper) || /^[A-Z0-9]+&[A-Z0-9]+$/.test(upper)) {
    return upper
  }
  if (/^[0-9]+[A-Z]+$/.test(upper)) {
    return upper
  }
  return upper.charAt(0) + upper.slice(1).toLowerCase()
}

function resolveUserNote(typedName: string, primaryName: string, candidate: CatalogAsset): string {
  const trimmed = typedName.trim()
  if (!trimmed || isRawFigi(trimmed)) {
    return ''
  }
  const lower = trimmed.toLowerCase()
  const known = [
    primaryName,
    candidate.name,
    candidate.ticker,
    candidate.compositeFIGI,
    candidate.shareClassFIGI
  ]
  for (const label of known) {
    if (!label) {
      continue
    }
    const target = label.toLowerCase()
    if (lower === target || (trimmed.length <= 6 && target.startsWith(lower))) {
      return ''
    }
  }
  return trimmed
}

/** Resolves a watchlist asset into clean display fields without leaking raw FIGIs or empty-field placeholders. */
export function resolveWatchDisplay(
  asset: { name: string; market: string; currency: string; candidate?: CatalogAsset },
  locale: string
): WatchDisplay {
  const ko = locale.toLowerCase().startsWith('ko')
  const candidate = asset.candidate
  if (!candidate) {
    const cleanName = asset.name.trim()
    return {
      primaryName: cleanName,
      ticker: '',
      exchange: asset.market.trim(),
      currency: asset.currency.trim(),
      figi: '',
      note: '',
      chartSymbol: cleanName.toUpperCase()
    }
  }
  const formattedName = formatCatalogCompanyName(candidate.name)
  const primaryName =
    (ko ? koreanAliasForFigi(candidate.figi) : undefined) || formattedName || candidate.ticker
  const ticker = candidate.ticker.trim()
  return {
    primaryName,
    ticker,
    exchange: asset.market.trim() || formatExchangeCode(candidate.exchCode),
    currency: asset.currency.trim(),
    figi: candidate.figi,
    note: resolveUserNote(asset.name, primaryName, candidate),
    chartSymbol: ticker || primaryName
  }
}

export function lookupChartCatalogMeta(
  symbol: string,
  locale: string
): { companyName: string; exchange: string } | null {
  const clean = symbol.trim()
  if (!clean) {
    return null
  }
  const exact = searchAssetCatalog(clean, 3).find(
    (item) =>
      item.ticker.toUpperCase() === clean.toUpperCase() ||
      item.figi.toUpperCase() === clean.toUpperCase()
  )
  if (!exact) {
    return null
  }
  const ko = locale.toLowerCase().startsWith('ko')
  return {
    companyName:
      (ko ? koreanAliasForFigi(exact.figi) : undefined) ||
      formatCatalogCompanyName(exact.name) ||
      exact.ticker,
    exchange: formatExchangeCode(exact.exchCode)
  }
}
