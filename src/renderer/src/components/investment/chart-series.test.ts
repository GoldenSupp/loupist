import { expect, it } from 'vitest'
import { heikinAshi, priceScale, seriesMode } from './chart-series'

it('replaces the live Heikin Ashi candle from the last closed seed without changing raw evidence', () => {
  const a = Object.freeze({ timestamp: 0, open: 8, high: 18, low: 6, close: 12 })
  const b = Object.freeze({ timestamp: 1, open: 18, high: 24, low: 17, close: 21 })
  const [seed] = heikinAshi([a])
  expect(seed).toEqual({ timestamp: 0, open: 10, high: 18, low: 6, close: 11 })
  expect(heikinAshi([b], seed)).toEqual([
    { timestamp: 1, open: 10.5, high: 24, low: 10.5, close: 20 }
  ])
  const correction = { ...b, close: 17 }
  expect(heikinAshi([correction], seed)).toEqual([heikinAshi([a, correction])[1]])
  expect(heikinAshi([correction], seed)[0].close).toBe(19)
})

it('keeps partial OHLC, sliced pins and invalid scale domains out of synthetic views', () => {
  expect(seriesMode('heikin', false, false)).toBe('area')
  expect(seriesMode('ohlc', false, false)).toBe('area')
  expect(seriesMode('heikin', true, true)).toBe('candles')
  expect(priceScale('logarithm', [{ timestamp: 0, low: -1, close: 1 }])).toBe('normal')
  expect(priceScale('percentage', [{ timestamp: 0, close: 0 }])).toBe('normal')
  expect(priceScale('logarithm', [{ timestamp: 0, close: 0.01 }])).toBe('logarithm')
})
