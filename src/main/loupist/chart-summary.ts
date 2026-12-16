import { priceChangePercent, type ChartState, type ChartSummary } from '../../shared/chart'

export function chartSummary(state: ChartState): ChartSummary {
  const { objectRef, name, symbol, mode, tf, source, resolutions, cursor, feed, updatedAt, bars } =
    state
  const close = bars.at(-1)?.close
  return {
    id: objectRef.id,
    name: name ?? objectRef.id,
    symbol,
    mode: mode ?? 'fixed',
    tf,
    source,
    resolutions: resolutions ?? [state.resolution],
    cursor,
    feed,
    updatedAt: updatedAt ?? feed?.received ?? 0,
    close,
    delta: close === undefined ? undefined : priceChangePercent(close, bars.at(-2)?.close)
  }
}
