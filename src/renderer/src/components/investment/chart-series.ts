import type { ChartBar, ChartLayout } from '../../../../shared/rpc-contract/chart-params'

export type SeriesMode = NonNullable<ChartLayout['series']>
export type PriceScale = NonNullable<ChartLayout['scale']>

export function seriesMode(
  requested: SeriesMode | undefined,
  candles: boolean,
  pinned: boolean
): SeriesMode {
  if (!candles) {
    return 'area'
  }
  // A pin can start mid-history. Reseeding synthetic candles there would change their values.
  if (pinned && requested === 'heikin') {
    return 'candles'
  }
  return requested ?? 'candles'
}

export function priceScale(
  requested: PriceScale | undefined,
  bars: ChartBar[],
  series?: SeriesMode
): PriceScale {
  if (requested === 'logarithm' && bars.some((b) => (b.low ?? b.close) <= 0)) {
    return 'normal'
  }
  if (
    requested === 'percentage' &&
    bars.some((b) => b.close <= 0 || (series === 'heikin' && (b.low ?? 0) <= 0))
  ) {
    return 'normal'
  }
  return requested ?? 'normal'
}

export function heikinAshi(bars: ChartBar[], previous?: ChartBar): ChartBar[] {
  return bars.map((bar) => {
    const { open, high, low, close } = bar
    if (open == null || high == null || low == null) {
      throw new Error('Incomplete candle')
    }
    const start =
      previous?.open != null ? previous.open / 2 + previous.close / 2 : open / 2 + close / 2
    previous = {
      ...bar,
      open: start,
      high: Math.max(high, start),
      low: Math.min(low, start),
      close: open / 4 + high / 4 + low / 4 + close / 4
    }
    return previous
  })
}
