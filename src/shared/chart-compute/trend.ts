import { rolling } from './window'
import type { PlotRow, StudyInstance } from './model'
import { atr, average, type Calculate, type Sample } from './rolling'

type Inputs = StudyInstance['params']

export function averages(instance: StudyInstance): Calculate {
  const {
    origin: { type },
    params: p
  } = instance
  const n = Number(p.length)
  if (type === 'HMA') {
    const half = average(Math.max(1, Math.floor(n / 2)), 'WMA')
    const full = average(n, 'WMA')
    const hull = average(Math.round(Math.sqrt(n)), 'WMA')
    return ({ source }, commit) => ({
      hma: hull(2 * half(source, commit) - full(source, commit), commit)
    })
  }
  if (type === 'MA_RIBBON') {
    const lines = [1, 2, 3, 4].map((i) => average(Number(p[`length${i}`]), p[`method${i}`]))
    return ({ source }, commit) => {
      const row: PlotRow = {}
      lines.forEach((line, i) => {
        row[`ma${i + 1}`] = line(source, commit)
      })
      return row
    }
  }
  if (type === 'EMA' || type === 'VOL') {
    const [a, b, c] = [n, Number(p.length2), Number(p.length3)].map((length) =>
      average(length, type === 'EMA' ? 'EMA' : 'SMA', p.seed === 'SMA')
    )
    return ({ source, volume }, commit): PlotRow =>
      type === 'VOL'
        ? { volume, ma1: a(volume, commit), ma2: b(volume, commit), ma3: c(volume, commit) }
        : { ema: a(source, commit), ema2: b(source, commit), ema3: c(source, commit) }
  }
  const line = average(n, type)
  const key = type.toLowerCase()
  return ({ source }, commit) => ({ [key]: line(source, commit) })
}

export function bands(instance: StudyInstance): Calculate {
  const {
    origin: { type },
    params: p
  } = instance
  const n = Number(p.length)
  const factor = Number(p.multiplier)
  if (type === 'DC') {
    const highest = rolling(n, 'high')
    const lowest = rolling(n, 'low')
    return ({ high, low }, commit) => {
      const upper = highest(high, commit)
      const lower = lowest(low, commit)
      return { basis: (upper + lower) / 2, upper, lower }
    }
  }
  const line = average(n, type === 'KC' ? 'EMA' : p.basis)
  const deviation = type === 'KC' ? atr(Number(p.atrLength)) : standardDeviation(n)
  return (bar, commit): PlotRow => {
    const basis = line(bar.source, commit)
    const width = factor * deviation(bar, commit)
    return type === 'BBW'
      ? { bbw: basis === 0 ? Number.NaN : (200 * width) / basis }
      : { basis, upper: basis + width, lower: basis - width }
  }
}

function standardDeviation(n: number) {
  const deviation = rolling(n, 'deviation')
  return (bar: Sample, commit: boolean) => deviation(bar.source, commit)
}

function midpoint(n: number) {
  const max = rolling(n, 'high')
  const min = rolling(n, 'low')
  return (bar: Sample, commit: boolean) => (max(bar.high, commit) + min(bar.low, commit)) / 2
}

export function ichimoku(p: Inputs): Calculate {
  const conversionLine = midpoint(Number(p.conversion))
  const baseLine = midpoint(Number(p.base))
  const span = midpoint(Number(p.spanB))
  return (bar, commit): PlotRow => {
    const conversion = conversionLine(bar, commit)
    const base = baseLine(bar, commit)
    return {
      conversion,
      base,
      lagging: bar.close,
      spanA: (conversion + base) / 2,
      spanB: span(bar, commit)
    }
  }
}

export function supertrend(p: Inputs): Calculate {
  const range = atr(Number(p.atrLength))
  const factor = Number(p.factor)
  let previousUpper = Number.NaN
  let previousLower = Number.NaN
  let previousClose = Number.NaN
  let wasUp = false
  return (bar, commit): PlotRow => {
    const width = factor * range(bar, commit)
    if (!Number.isFinite(width)) {
      return {}
    }
    const center = (bar.high + bar.low) / 2
    const upper =
      previousClose <= previousUpper ? Math.min(center + width, previousUpper) : center + width
    const lower =
      previousClose >= previousLower ? Math.max(center - width, previousLower) : center - width
    const up = Number.isFinite(previousClose) && (wasUp ? bar.close >= lower : bar.close > upper)
    if (commit) {
      previousClose = bar.close
      previousUpper = upper
      previousLower = lower
      wasUp = up
    }
    return { middle: (bar.open + bar.close) / 2, [up ? 'up' : 'down']: up ? lower : upper }
  }
}

type SarState = { rising: boolean; extreme: number; sar: number; rate: number }
export function parabolic(p: Inputs): Calculate {
  const start = Number(p.start)
  const maximum = Number(p.maximum)
  const step = Number(p.increment)
  let state: SarState | undefined
  let previous: Sample | undefined
  let earlier: Sample | undefined
  return (bar, commit): PlotRow => {
    if (!previous) {
      if (commit) {
        previous = bar
      }
      return {}
    }
    const higher = bar.close > previous.close
    let { rising, extreme, sar, rate } = state ?? {
      rising: higher,
      extreme: higher ? bar.high : bar.low,
      sar: higher ? previous.low : previous.high,
      rate: start
    }
    sar += rate * (extreme - sar)
    if (rising ? sar > bar.low : sar < bar.high) {
      sar = rising ? Math.max(bar.high, extreme) : Math.min(bar.low, extreme)
      rising = !rising
      extreme = rising ? bar.high : bar.low
      rate = start
    } else if (rising ? bar.high > extreme : bar.low < extreme) {
      extreme = rising ? bar.high : bar.low
      rate = Math.min(rate + step, maximum)
    }
    sar = rising
      ? Math.min(sar, previous.low, earlier?.low ?? previous.low)
      : Math.max(sar, previous.high, earlier?.high ?? previous.high)
    if (commit) {
      earlier = previous
      previous = bar
      state = { rising, extreme, sar, rate }
    }
    return { sar }
  }
}
