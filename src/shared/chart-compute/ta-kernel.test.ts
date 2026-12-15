import { expect, it } from 'vitest'
import { createStudy, normalizeStudies, patchStudy, TaKernel, type StudyValue } from './index'

function kernel(type: string, params: Record<string, StudyValue>) {
  return new TaKernel(createStudy(type, 'study', 'user', { params }))
}

function bar(close: number, timestamp: number) {
  return { timestamp, close, open: close, high: close + 1, low: close - 1 }
}

it('replaces the last change before rolling forward the next Wilder averages', () => {
  const rsi = kernel('RSI', { length: 3 })
  const rows = rsi.reset([10, 12, 11, 14, 13].map(bar))
  expect(rows.slice(0, 3)).toEqual([{}, {}, {}])
  expect(rows[3].rsi).toBeCloseTo(83.33333333333333, 11)
  expect(rows[4].rsi).toBeCloseTo(66.66666666666667, 11)
  rsi.update(bar(1, 4))
  expect(rsi.update(bar(18, 4))[0].row.rsi).toBeCloseTo(91.66666666666667, 11)
  expect(rsi.update(bar(17, 5))[0].row.rsi).toBeCloseTo(77.19298245614036, 11)
})

it('keeps migrated MACD seeds and scale after editing lengths and saving again', () => {
  const [legacy] = normalizeStudies(['MACD'])
  const params = { fast: 2, slow: 3, signal: 2 }
  const [reopened] = normalizeStudies(JSON.parse(JSON.stringify([patchStudy(legacy, { params })])))
  const input = [10, 12, 14, 13].map(bar)
  expect(new TaKernel(reopened).reset(input)).toEqual([
    {},
    {},
    { macd: 1 },
    { macd: 0.5, signal: 0.75, histogram: -0.5 }
  ])
  const fresh = kernel('MACD', params).reset(input)
  expect(fresh[0]).toEqual({ macd: 0, signal: 0, histogram: 0 })
  expect(fresh[3].histogram).toBeCloseTo(-0.064814814814815, 12)
})

it('evicts past outliers without contaminating later windows or the provisional value', () => {
  const prices = [1e12, 1, 2, 3, 4, 5].map(bar)
  const bands = kernel('BB', { length: 5 })
  expect(bands.reset(prices)[5].upper).toBeCloseTo(5.82842712474619, 12)
  expect(bands.update(bar(0, 5))[0].row.lower).toBeCloseTo(-0.82842712474619, 12)
  const wma = kernel('WMA', { length: 5 })
  expect(wma.reset(prices)[5].wma).toBeCloseTo(3.66666666666667, 12)
  expect(wma.update(bar(6, 6))[0].row.wma).toBeCloseTo(4.66666666666667, 12)
})

it('flips a trend only once on a rewritten gap and carries the closed true range forward', () => {
  const trend = kernel('SUPERTREND', { atrLength: 2, factor: 1 })
  expect(trend.reset([10, 12, 14].map(bar))).toEqual([
    {},
    { down: 14.5, middle: 12 },
    { down: 14.5, middle: 14 }
  ])
  expect(trend.update(bar(16, 2))[0].row).toEqual({ up: 12.25, middle: 16 })
  expect(trend.update(bar(11, 3))[0].row).toEqual({ down: 15.875, middle: 11 })
})

it('revises displaced cloud values at their displayed indices', () => {
  const study = createStudy('ICHIMOKU', 'cloud', 'user', {
    params: { conversion: 2, base: 3, spanB: 4, displacement: 3 }
  })
  const cloud = new TaKernel(study, { projectForward: true })
  const bars = [10, 12, 14, 13, 16, 17].map(bar)
  expect(new TaKernel(study).reset(bars)).toHaveLength(6)
  cloud.reset(bars)
  expect(cloud.update(bar(20, 5))).toEqual([
    { index: 3, row: { conversion: 13.5, base: 13, lagging: 20 } },
    { index: 5, row: { conversion: 18, base: 16.5, spanA: 13.25, spanB: 12 } },
    { index: 7, row: { spanA: 17.25, spanB: 16.5 } }
  ])
  expect(cloud.update(bar(8, 6)).at(-1)).toEqual({ index: 8, row: { spanA: 14, spanB: 14 } })
})

it('distinguishes missing and zero volume when rolling and resetting an anchor', () => {
  const vwap = kernel('VWAP', { source: 'close' })
  const day = 86400000
  vwap.reset([
    { timestamp: day - 2, close: 10, volume: 1 },
    { timestamp: day - 1, close: 14, volume: 3 }
  ])
  expect(vwap.update({ timestamp: day - 1, close: 14, volume: 1 })[0].row).toEqual({
    vwap: 12,
    upper1: 14,
    lower1: 10
  })
  expect(vwap.update({ timestamp: day, close: 100, volume: 0 })[0].row).toEqual({})
  const volume = kernel('VOL', { length: 2 })
  expect(
    volume.reset([4, 0, null, 2, 8].map((v, timestamp) => ({ timestamp, close: 1, volume: v })))
  ).toEqual([{ volume: 4 }, { volume: 0, ma1: 2 }, {}, { volume: 2 }, { volume: 8, ma1: 5 }])
})

it('preserves multiplicity while updating CCI around a zero crossing', () => {
  const cci = kernel('CCI', { length: 4, source: 'close' })
  expect(cci.reset([0, 1, -0, -0].map(bar))[3].cci).toBeCloseTo(-44.44444444444444, 12)
  cci.reset([-4, 2, -4, 2].map(bar))
  expect(cci.update(bar(6, 3))[0].row.cci).toBeCloseTo(100, 12)
  expect(cci.update(bar(-4, 4))[0].row.cci).toBeCloseTo(-66.66666666666667, 12)
  expect(cci.update(bar(6, 5))[0].row.cci).toBeCloseTo(66.66666666666667, 12)
})
