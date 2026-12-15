import { rolling, lagged } from './window'
import type { PlotRow, StudyInstance } from './model'
import { average, rsi, trueRange, type Calculate, type Sample } from './rolling'

type Inputs = StudyInstance['params']

export function macd(p: Inputs): Calculate {
  const fast = average(Number(p.fast), 'EMA', p.seed === 'SMA')
  const slow = average(Number(p.slow), 'EMA', p.seed === 'SMA')
  const ema = average(Number(p.signal), 'EMA', p.seed === 'SMA')
  const scale = p.doubleHistogram ? 2 : 1
  return ({ source }, commit) => {
    const value = fast(source, commit) - slow(source, commit)
    const signal = ema(value, commit)
    return { macd: value, signal, histogram: (value - signal) * scale }
  }
}

export function relativeStrength(p: Inputs): Calculate {
  const strength = rsi(Number(p.length))
  const smooth = average(Number(p.smoothing), p.method)
  return ({ source }, commit) => {
    const value = strength(source, commit)
    return { rsi: value, signal: smooth(value, commit) }
  }
}

function kdj(kLength: number, dLength: number) {
  let lastK = 50
  let lastD = 50
  return (value: number, commit: boolean): PlotRow => {
    if (!Number.isFinite(value)) {
      return {}
    }
    const k = ((kLength - 1) * lastK + value) / kLength
    const d = ((dLength - 1) * lastD + k) / dLength
    if (commit) {
      lastK = k
      lastD = d
    }
    return { k, d, j: 3 * k - 2 * d }
  }
}

export function stochastic(instance: StudyInstance): Calculate {
  const {
    origin: { type },
    params: p
  } = instance
  const highest = rolling(Number(p.length), 'high')
  const lowest = rolling(Number(p.length), 'low')
  const strength = type === 'STOCH_RSI' ? rsi(Number(p.rsiLength)) : undefined
  const smoothK = average(Number(p.smoothK), 'SMA')
  const smoothD = average(Number(p.smoothD), 'SMA')
  const oscillator = kdj(Number(p.smoothK), Number(p.smoothD))
  return ({ high, low, close, source }, commit): PlotRow => {
    const index = strength?.(source, commit)
    const upper = highest(index ?? high, commit)
    const lower = lowest(index ?? low, commit)
    const span = upper - lower
    const price = index ?? close
    if (type === 'WILLR') {
      return { willr: span ? ((price - upper) / span) * 100 : Number.NaN }
    }
    const raw =
      span === 0 && type === 'KDJ' ? 0 : span ? ((price - lower) / span) * 100 : Number.NaN
    if (type === 'KDJ') {
      return oscillator(raw, commit)
    }
    const k = smoothK(raw, commit)
    return { k, d: smoothD(k, commit) }
  }
}

export function roc(n: number): Calculate {
  const lag = lagged(n)
  return ({ source }, commit) => {
    const base = lag(source, commit)
    return { roc: base ? ((source - base) / base) * 100 : Number.NaN }
  }
}

export function directional(p: Inputs): Calculate {
  const n = Number(p.length)
  const plus = average(n, 'RMA')
  const minus = average(n, 'RMA')
  const range = average(n, 'RMA')
  const index = average(Number(p.smoothing), 'RMA')
  let previous: Sample | undefined
  return (bar, commit): PlotRow => {
    const prior = previous
    if (commit) {
      previous = bar
    }
    if (!prior) {
      return {}
    }
    const higher = bar.high - prior.high
    const lower = prior.low - bar.low
    const positive = plus(higher > lower && higher > 0 ? higher : 0, commit)
    const negative = minus(lower > higher && lower > 0 ? lower : 0, commit)
    const tr = range(trueRange(bar, prior.close), commit)
    const plusDI = tr === 0 ? 0 : (100 * positive) / tr
    const minusDI = tr === 0 ? 0 : (100 * negative) / tr
    const sum = plusDI + minusDI
    const dx = sum === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / sum
    return { plusDI, minusDI, adx: index(dx, commit) }
  }
}
