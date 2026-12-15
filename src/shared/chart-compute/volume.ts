import { rolling } from './window'
import { bucket } from '../chart'
import type { PlotRow, StudyInstance } from './model'
import { average, type Calculate } from './rolling'

type Inputs = StudyInstance['params']

export function vwap(p: Inputs): Calculate {
  const interval = p.anchor === 'Week' ? '1W' : p.anchor === 'Month' ? '1M' : '1D'
  let anchor = Number.NaN
  let accumulated = 0
  let mean = 0
  let squares = 0
  return ({ timestamp, source, volume }, commit): PlotRow => {
    const key = bucket(timestamp, interval)
    const reset = key !== anchor
    const weight = (reset ? 0 : accumulated) + volume
    const prior = reset || !accumulated ? source : mean
    const center = weight ? prior + (source - prior) * (volume / weight) : source
    const variance = (reset ? 0 : squares) + volume * (source - prior) * (source - center)
    if (commit) {
      anchor = key
      accumulated = weight
      mean = center
      squares = variance
    }
    if (!weight) {
      return {}
    }
    const row: PlotRow = { vwap: center }
    const std = Math.sqrt(Math.max(0, variance) / weight)
    for (let i = 1; i <= Number(p.bands); i++) {
      row[`upper${i}`] = center + i * std
      row[`lower${i}`] = center - i * std
    }
    return row
  }
}

export function obv(p: Inputs): Calculate {
  const smooth = average(Number(p.smoothing), p.method)
  let previous = Number.NaN
  let total = 0
  return ({ close, volume }, commit) => {
    const value = Number.isFinite(previous) ? total + Math.sign(close - previous) * volume : 0
    if (commit) {
      previous = close
      total = value
    }
    return { obv: value, signal: smooth(value, commit) }
  }
}

export function cmf(n: number): Calculate {
  const flow = rolling(n, 'sum')
  const volumes = rolling(n, 'sum')
  return ({ high, low, close, volume }, commit) => {
    const ratio = high === low ? 0 : (close - low - (high - close)) / (high - low)
    const amount = flow(ratio * volume, commit)
    const total = volumes(volume, commit)
    return { cmf: total ? amount / total : Number.NaN }
  }
}

export function mfi(n: number): Calculate {
  const positive = rolling(n, 'sum')
  const negative = rolling(n, 'sum')
  let previous = Number.NaN
  return ({ source, volume }, commit): PlotRow => {
    const prior = previous
    if (commit) {
      previous = source
    }
    if (!Number.isFinite(prior)) {
      return {}
    }
    const amount = source * volume
    const up = positive(source > prior ? amount : 0, commit)
    const down = negative(source < prior ? amount : 0, commit)
    return { mfi: up + down === 0 ? Number.NaN : (100 * up) / (up + down) }
  }
}
