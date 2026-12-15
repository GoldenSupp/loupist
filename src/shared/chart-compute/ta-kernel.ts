import type { ChartBar } from '../rpc-contract/chart-params'
import { studySpec } from './catalog'
import { commodity } from './cci'
import type { PlotRow, StudyInstance, StudyValue } from './model'
import { directional, macd, relativeStrength, roc, stochastic } from './momentum'
import { atr, type Calculate, type Sample } from './rolling'
import { averages, bands, ichimoku, parabolic, supertrend } from './trend'
import { cmf, mfi, obv, vwap } from './volume'

function compile(study: StudyInstance): Calculate {
  const p = study.params
  const n = Number(p.length)
  switch (study.origin.type) {
    case 'SMA':
    case 'EMA':
    case 'WMA':
    case 'HMA':
    case 'MA_RIBBON':
    case 'VOL':
      return averages(study)
    case 'VWAP':
      return vwap(p)
    case 'BB':
    case 'BBW':
    case 'KC':
    case 'DC':
      return bands(study)
    case 'SUPERTREND':
      return supertrend(p)
    case 'PSAR':
      return parabolic(p)
    case 'ICHIMOKU':
      return ichimoku(p)
    case 'OBV':
      return obv(p)
    case 'CMF':
      return cmf(n)
    case 'MFI':
      return mfi(n)
    case 'RSI':
      return relativeStrength(p)
    case 'MACD':
      return macd(p)
    case 'STOCH':
    case 'STOCH_RSI':
    case 'KDJ':
    case 'WILLR':
      return stochastic(study)
    case 'CCI':
      return commodity(n)
    case 'ROC':
      return roc(n)
    case 'ATR': {
      const range = atr(n, p.method)
      return (bar, commit) => ({ atr: range(bar, commit) })
    }
    case 'ADX':
      return directional(p)
  }
}

function sourceValue(bar: Sample, key: StudyValue) {
  const { open, high, low, close, volume } = bar
  switch (key) {
    case 'open':
      return open
    case 'high':
      return high
    case 'low':
      return low
    case 'volume':
      return volume
    case 'hl2':
      return (high + low) / 2
    case 'hlc3':
      return (high + low + close) / 3
    case 'hlcc4':
      return (high + low + 2 * close) / 4
    case 'ohlc4':
      return (open + high + low + close) / 4
    default:
      return close
  }
}

function compact(row: PlotRow) {
  for (const key of Object.keys(row)) {
    if (!Number.isFinite(row[key])) {
      delete row[key]
    }
  }
  return row
}

export function studyLag(study: StudyInstance): number {
  return study.origin.type === 'ICHIMOKU'
    ? Number(study.params.displacement) - 1
    : Math.max(0, -Number(study.params.offset ?? 0))
}

export class TaKernel {
  private readonly study: StudyInstance
  private readonly candles: boolean
  private readonly volume: boolean
  private readonly offset: number
  private readonly lag: number
  private calculate?: Calculate
  private last?: ChartBar
  private raw: PlotRow[] = []
  rows: PlotRow[] = []

  constructor(study: StudyInstance) {
    const spec = studySpec(study.origin.type)
    this.study = study
    this.candles = !!spec.candles
    this.volume = !!spec.volume
    this.offset = Number(study.params.offset ?? 0)
    this.lag = studyLag(study)
  }

  private sample(bar: ChartBar, commit: boolean): PlotRow {
    const sample = {
      timestamp: bar.timestamp,
      close: bar.close,
      open: bar.open ?? Number.NaN,
      low: bar.low ?? Number.NaN,
      high: bar.high ?? Number.NaN,
      volume: bar.volume ?? Number.NaN,
      source: bar.close
    }
    sample.source = sourceValue(sample, this.study.params.source)
    if (
      !Number.isFinite(sample.source) ||
      (this.candles && (bar.high == null || bar.low == null || bar.open == null)) ||
      (this.volume && bar.volume == null)
    ) {
      if (commit) {
        this.calculate = undefined
      }
      return {}
    }
    this.calculate ??= compile(this.study)
    return compact(this.calculate(sample, commit))
  }

  private align(index: number): PlotRow {
    if (!this.lag || this.offset) {
      return this.raw[index - this.offset] ?? {}
    }
    const { conversion, base } = this.raw[index]
    const cloud = this.raw[index - this.lag]
    return compact({
      conversion,
      base,
      spanA: cloud?.spanA,
      spanB: cloud?.spanB,
      lagging: this.raw[index + this.lag]?.lagging
    })
  }

  reset(bars: readonly ChartBar[]): PlotRow[] {
    this.calculate = undefined
    this.raw = bars.map((bar, i) => this.sample(bar, i < bars.length - 1))
    this.rows = this.lag || this.offset ? this.raw.map((_, i) => this.align(i)) : this.raw
    const last = bars.at(-1)
    this.last = last ? { ...last } : undefined
    return this.rows
  }

  update(bar: ChartBar): { index: number; row: PlotRow }[] {
    if (this.last && bar.timestamp < this.last.timestamp) {
      throw new Error('Earlier chart bars require a full study reset')
    }
    const append = this.last?.timestamp !== bar.timestamp
    if (append && this.last) {
      this.sample(this.last, true)
    }
    const index = this.rows.length - (append ? 0 : 1)
    this.last = { ...bar }
    this.raw[index] = this.sample(bar, false)
    const row = this.align(index)
    this.rows[index] = row
    const patches = [{ index, row }]
    const lag = this.lag
    if (lag > 0 && index >= lag) {
      this.rows[index - lag] = this.align(index - lag)
      patches.unshift({ index: index - lag, row: this.rows[index - lag] })
    }
    return patches
  }
}
