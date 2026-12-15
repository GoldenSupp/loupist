import { average, rsi } from '../chart-compute/rolling'
import { lagged, rolling } from '../chart-compute/window'
import { positional } from './arguments'
import { fail, maxLookback, unsupported } from './diagnostic'
import { finite, numeric, requireType, type Cell, type Frame, type Graph } from './graph'
import { seriesOperations } from './series'
import type { Call } from './parser'
import {
  extremeOffset,
  occurrence,
  pivot,
  range,
  regression,
  correlation,
  stoch,
  vwma
} from './windows'

function crossover(name: string, a: Cell, b: Cell) {
  let x = Number.NaN
  let y = Number.NaN
  return ({ commit }: Frame) => {
    const up = x <= y && a.value > b.value
    const down = x >= y && a.value < b.value
    if (commit) {
      x = a.value
      y = b.value
    }
    return Number((name !== 'ta.crossunder' && up) || (name !== 'ta.crossover' && down))
  }
}

function counter(source: Cell, elapsed: boolean) {
  let previous = Number.NaN
  return ({ commit }: Frame) => {
    if (!elapsed && !Number.isFinite(source.value)) {
      return Number.NaN
    }
    const result = elapsed ? (source.value ? 0 : previous + 1) : (previous || 0) + source.value
    if (commit) {
      previous = finite(result)
    }
    return result
  }
}

export function technical(graph: Graph, call: Call, args: Cell[]): Cell[] {
  const { name, at } = call
  graph.stateful(at)
  const [a, b] = args
  const count = (min: number, max = min) => positional(call, min, max)
  const length = (i: number, min = 1) =>
    numeric(call.args[i].expr.at, args[i], min, maxLookback, true)
  const factor = (i: number) => numeric(call.args[i].expr.at, args[i], 0.000001, 10000)
  const { single, window, builtin } = seriesOperations(graph, at, a)
  if (name === 'ta.valuewhen' || name === 'ta.barssince') {
    count(name === 'ta.valuewhen' ? 2 : 1, name === 'ta.valuewhen' ? 3 : 1)
    requireType(at, a, 'bool')
    if (name === 'ta.barssince') {
      return single(() => counter(a, true))
    }
    const k = args[2] ? length(2, 0) : 0
    return single(() => occurrence(a, b, k), k + 1, b.type)
  }
  for (const [i, arg] of args.entries()) {
    const bool =
      name === 'ta.tr' ||
      (i === 2 && (name === 'ta.stdev' || name === 'ta.variance')) ||
      (name === 'ta.change' && i === 0 && arg.type === 'bool')
    requireType(call.args[i].expr.at, arg, bool ? 'bool' : 'number')
  }

  switch (name) {
    case 'ta.sma':
    case 'ta.ema':
    case 'ta.wma':
    case 'ta.rma':
    case 'ta.rsi':
    case 'ta.sum':
    case 'math.sum': {
      count(2)
      const n = length(1)
      if (name === 'ta.rsi') {
        return window(() => rsi(n), 0)
      }
      if (name.endsWith('.sum')) {
        return window(() => rolling(n, 'sum'), n)
      }
      return window(
        () => average(n, name.slice(3).toUpperCase()),
        name === 'ta.ema' || name === 'ta.rma' ? 0 : n
      )
    }
    case 'ta.vwma':
    case 'ta.hma':
    case 'ta.cci':
    case 'ta.mfi':
    case 'ta.roc': {
      count(2)
      const n = length(1)
      if (name === 'ta.vwma') {
        return single(() => vwma(a, n), 2 * n)
      }
      const type =
        name === 'ta.hma' ? 'HMA' : name === 'ta.cci' ? 'CCI' : name === 'ta.mfi' ? 'MFI' : 'ROC'
      return builtin(type, { length: n }, [type.toLowerCase()], 2 * n, a)
    }
    case 'ta.vwap':
      count(0, 1)
      return builtin('VWAP', { bands: 0 }, ['vwap'], 0, a ?? graph.source('hlc3'))
    case 'ta.atr':
      count(1)
      return builtin('ATR', { length: length(0) }, ['atr'])
    case 'ta.tr':
      count(0, 1)
      if (a?.mode === 'series') {
        fail(at, 'TYPE_ERROR', 'Use a constant or input for handle_na.')
      }
      return single(() => range(!a || !!a.value))
    case 'ta.macd': {
      count(4)
      const fast = length(1)
      const slow = length(2)
      if (fast >= slow) {
        fail(at, 'INVALID_INPUT', 'Fast length must be less than slow length.')
      }
      return builtin(
        'MACD',
        { fast, slow, signal: length(3) },
        ['macd', 'signal', 'histogram'],
        0,
        a
      )
    }
    case 'ta.bb':
    case 'ta.bbw': {
      count(3)
      const n = length(1)
      const bands = name === 'ta.bb'
      return builtin(
        bands ? 'BB' : 'BBW',
        { length: n, multiplier: factor(2) },
        bands ? ['basis', 'upper', 'lower'] : ['bbw'],
        2 * n,
        a
      )
    }
    case 'ta.supertrend':
      count(2)
      return builtin('SUPERTREND', { factor: factor(0), atrLength: length(1) }, [
        'line',
        'direction'
      ])
    case 'ta.sar': {
      count(3)
      const start = factor(0)
      const maximum = factor(2)
      if (start > maximum) {
        fail(at, 'INVALID_INPUT', 'Start must not exceed maximum.')
      }
      return builtin('PSAR', { start, increment: factor(1), maximum }, ['sar'])
    }
    case 'ta.dmi':
      count(2)
      return builtin('ADX', { length: length(0), smoothing: length(1) }, [
        'plusDI',
        'minusDI',
        'adx'
      ])
    case 'ta.stoch': {
      count(4)
      const n = length(3)
      return single(() => stoch(args, n), n * 2)
    }
    case 'ta.stdev':
    case 'ta.variance': {
      count(2, 3)
      const n = length(1)
      const bias = args[2]
      if (bias?.mode === 'series') {
        fail(at, 'TYPE_ERROR', 'Use a constant or input for biased.')
      }
      const correction = bias && !bias.value ? Math.sqrt(n / (n - 1)) : 1
      return window(() => {
        const f = rolling(n, 'deviation')
        return (v, c) => {
          const x = correction * f(v, c)
          return name === 'ta.stdev' ? x : x * x
        }
      }, n)
    }
    case 'ta.cross':
    case 'ta.crossover':
    case 'ta.crossunder':
      count(2)
      return single(() => crossover(name, a, b), 0, 'bool')
    case 'ta.cum':
      count(1)
      return single(() => counter(a, false))
    case 'ta.change':
    case 'ta.mom': {
      count(name === 'ta.change' ? 1 : 2, 2)
      const n = b ? length(1) : 1
      return window(
        () => {
          const past = lagged(n)
          return (v, c) => {
            const prev = past(v, c)
            return a.type === 'bool' ? Number(Number.isFinite(prev) && prev !== v) : v - prev
          }
        },
        n,
        a,
        a.type
      )
    }
    case 'ta.highest':
    case 'ta.lowest':
    case 'ta.highestbars':
    case 'ta.lowestbars': {
      count(1, 2)
      const n = length(args.length - 1)
      const high = name.startsWith('ta.highest')
      const field = high ? 'high' : 'low'
      return window(
        () => (name.endsWith('bars') ? extremeOffset(n, high) : rolling(n, field)),
        n,
        b ? a : graph.source(field)
      )
    }
    case 'ta.rising':
    case 'ta.falling': {
      count(2)
      const n = length(1)
      const high = name === 'ta.rising'
      return window(
        () => {
          const f = rolling(n, high ? 'high' : 'low')
          let prior = Number.NaN
          return (v, c) => {
            const value = Number(high ? v > prior : v < prior)
            if (c) {
              prior = f(v, c)
            }
            return value
          }
        },
        n,
        a,
        'bool'
      )
    }
    case 'ta.linreg': {
      count(2, 3)
      const n = length(1)
      const offset = args[2] ? length(2, 0) : 0
      return window(() => regression(n, offset), 2 * n)
    }
    case 'ta.correlation': {
      count(3)
      const n = length(2, 2)
      return single(() => {
        const step = correlation(n)
        return ({ commit }) => step(a.value, b.value, commit)
      }, n)
    }
    case 'ta.pivothigh':
    case 'ta.pivotlow': {
      count(2, 3)
      const high = name === 'ta.pivothigh'
      const right = length(args.length - 1, 0)
      const n = right + length(args.length - 2, 0) + 1
      if (n > maxLookback) {
        fail(at, 'INVALID_INPUT', `Pivot window must fit in ${maxLookback} bars.`)
      }
      return window(
        () => pivot(n, high, right),
        n,
        args[2] ? a : graph.source(high ? 'high' : 'low')
      )
    }
  }
  return unsupported(at, name)
}
