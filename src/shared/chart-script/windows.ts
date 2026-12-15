import { rolling, rollingAggregate, type Series } from '../chart-compute/window'
import { trueRange } from '../chart-compute/rolling'
import type { Cell, Frame } from './graph'

export function extremeOffset(n: number, high: boolean): Series {
  const empty = { n: 0, price: Number.NaN, offset: Number.NaN }
  const aggregate = rollingAggregate(n, empty, (a, b) => {
    if (!a.n || !b.n) {
      return a.n ? a : b
    }
    const first = high ? a.price > b.price : a.price < b.price
    return {
      n: a.n + b.n,
      price: first ? a.price : b.price,
      offset: first ? a.offset - b.n : b.offset
    }
  })
  return (value, commit) =>
    aggregate(Number.isFinite(value) ? { n: 1, price: value, offset: 0 } : empty, commit).offset
}

export function pivot(n: number, high: boolean, right: number): Series {
  const offset = extremeOffset(n, high)
  const ring = new Float64Array(right)
  let i = 0
  return (value, commit) => {
    const pos = offset(value, commit)
    const candidate = right ? ring[i] : value
    if (commit && right) {
      ring[i] = value
      i = (i + 1) % right
    }
    return pos === -right ? candidate : Number.NaN
  }
}

export function correlation(length: number) {
  const empty = { n: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 }
  const aggregate = rollingAggregate(length, empty, (a, b) => {
    if (!a.n || !b.n) {
      return a.n ? a : b
    }
    const n = a.n + b.n
    const dx = b.x - a.x
    const dy = b.y - a.y
    const weight = (a.n * b.n) / n
    return {
      n,
      x: a.x + (dx * b.n) / n,
      y: a.y + (dy * b.n) / n,
      xx: a.xx + b.xx + dx * dx * weight,
      yy: a.yy + b.yy + dy * dy * weight,
      xy: a.xy + b.xy + dx * dy * weight
    }
  })
  return (x: number, y: number, commit: boolean) => {
    const value =
      Number.isFinite(x) && Number.isFinite(y) ? { n: 1, x, y, xx: 0, yy: 0, xy: 0 } : empty
    const { xx, yy, xy } = aggregate(value, commit)
    if (xx <= 0 || yy <= 0) {
      return Number.NaN
    }
    const coefficient = xy / (Math.sqrt(xx) * Math.sqrt(yy))
    return Math.max(-1, Math.min(1, coefficient))
  }
}

export function regression(n: number, offset: number): Series {
  const simple = rolling(n, 'SMA')
  const weighted = rolling(n, 'WMA')
  return (value, commit) => {
    const average = simple(value, commit)
    const slope = n === 1 ? 0 : (6 * (weighted(value, commit) - average)) / (n - 1)
    return average + slope * ((n - 1) / 2 - offset)
  }
}

export function vwma(source: Cell, n: number) {
  const amounts = rolling(n, 'sum')
  const weights = rolling(n, 'sum')
  return ({ sample, commit }: Frame) => {
    const volume = Number.isFinite(source.value) ? sample.volume : Number.NaN
    const numerator = amounts(source.value * volume, commit)
    const total = weights(volume, commit)
    return numerator / total
  }
}

export function stoch([price, high, low]: Cell[], n: number) {
  const highs = rolling(n, 'high')
  const lows = rolling(n, 'low')
  return ({ commit }: Frame) => {
    const upper = highs(high.value, commit)
    const lower = lows(low.value, commit)
    return ((price.value - lower) / (upper - lower)) * 100
  }
}

export function range(handleMissing: boolean) {
  let prior = Number.NaN
  return ({ sample, commit }: Frame) => {
    const result = handleMissing || Number.isFinite(prior) ? trueRange(sample, prior) : Number.NaN
    if (commit) {
      prior = sample.close
    }
    return result
  }
}

export function occurrence(when: Cell, source: Cell, k: number) {
  const ring = new Float64Array(k + 1).fill(Number.NaN)
  let index = 0
  return ({ commit }: Frame) => {
    const match = !!when.value
    const slot = (index + (match ? 1 : 0)) % ring.length
    const value = match && k === 0 ? source.value : ring[slot]
    if (commit && match) {
      ring[index] = source.value
      index = slot
    }
    return value
  }
}
