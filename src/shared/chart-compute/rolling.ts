import { rolling, type Series } from './window'
import type { PlotRow, StudyValue } from './model'

export type Sample = {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  source: number
}

// Provisional samples read the state after the last closed bar without advancing it.
export type Calculate = (sample: Sample, commit: boolean) => PlotRow

export function average(length: number, kind: StudyValue, seedSma = false): Series {
  if (!length) {
    return () => Number.NaN
  }
  if (kind === 'SMA' || kind === 'WMA') {
    return rolling(length, kind)
  }
  const smaSeed = kind === 'RMA' || seedSma
  let n = 0
  let sum = 0
  let prev = Number.NaN
  return (value, commit) => {
    if (!Number.isFinite(value)) {
      if (commit) {
        n = sum = 0
        prev = Number.NaN
      }
      return Number.NaN
    }
    const first = smaSeed ? length : 1
    const next =
      n < first
        ? n === first - 1
          ? (sum + value) / first
          : Number.NaN
        : kind === 'RMA'
          ? ((length - 1) * prev + value) / length
          : (2 * value + (length - 1) * prev) / (length + 1)
    if (commit) {
      if (n < first) {
        sum += value
      }
      n++
      prev = next
    }
    return next
  }
}

export function rsi(length: number): Series {
  const gain = average(length, 'RMA')
  const loss = average(length, 'RMA')
  let prior = Number.NaN
  return (source, commit) => {
    const change = source - prior
    if (commit) {
      prior = source
    }
    const up = gain(Math.max(0, change), commit)
    const down = loss(Math.max(0, -change), commit)
    return down === 0 ? 100 : 100 - 100 / (1 + up / down)
  }
}

export function trueRange({ high, low }: Sample, prior: number) {
  return Number.isFinite(prior)
    ? Math.max(high - low, Math.abs(high - prior), Math.abs(low - prior))
    : high - low
}

export function atr(length: number, method: StudyValue = 'RMA') {
  const smooth = average(length, method)
  let prior = Number.NaN
  return (bar: Sample, commit: boolean) => {
    const range = trueRange(bar, prior)
    if (commit) {
      prior = bar.close
    }
    return smooth(range, commit)
  }
}
