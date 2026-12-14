import type { PortfolioView } from '../../../../shared/portfolio/portfolio'

export { SAMPLE_SERIES_META } from '../../../../shared/chart-sample'

export type SampleWatchItem = {
  symbol: string
  market: string
  currency: string
  lastPrice: string
  deltaPct: string
  positive: boolean
}

export const SAMPLE_ID = 'luma-sample' as const

export const SAMPLE_WATCHLIST_ITEMS: readonly SampleWatchItem[] = [
  {
    symbol: 'LUMA',
    market: 'XNAS',
    currency: 'USD',
    lastPrice: '$116.40',
    deltaPct: '+8.58%',
    positive: true
  },
  {
    symbol: 'NVDA',
    market: 'XNAS',
    currency: 'USD',
    lastPrice: '$138.25',
    deltaPct: '+2.14%',
    positive: true
  },
  {
    symbol: 'TSM',
    market: 'XNYS',
    currency: 'USD',
    lastPrice: '$194.10',
    deltaPct: '-0.64%',
    positive: false
  }
]

export function createSamplePortfolioPositions(): PortfolioView['positions'] {
  const observedUs = Date.UTC(2026, 9, 29, 20, 0, 0) * 1000
  const observation = {
    observedUs,
    revision: 1,
    object: {
      sourceId: 'loupist-sample',
      objectId: 'sample-book',
      revision: 'v2026-10-29',
      representation: 'sample'
    }
  }
  return [
    {
      holding: {
        positionId: 'sample-luma',
        assetId: null,
        name: 'LUMA',
        market: 'XNAS',
        currency: 'USD',
        unit: 'shares',
        quantity: { value: '12', scale: 0 },
        valuation: null,
        isCash: false
      },
      observation,
      valuationStatus: 'missing',
      unrealizedPnlStatus: 'missing'
    },
    {
      holding: {
        positionId: 'sample-usd',
        assetId: null,
        name: 'USD Cash Reserve',
        market: 'LOCAL',
        currency: 'USD',
        unit: 'USD',
        quantity: { value: '14250.00', scale: 2 },
        valuation: null,
        isCash: true
      },
      observation,
      valuationStatus: 'missing',
      unrealizedPnlStatus: 'missing'
    }
  ]
}
