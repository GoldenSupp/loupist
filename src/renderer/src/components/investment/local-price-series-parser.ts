import { translate } from '@/i18n/i18n'
import {
  ChartBarSchema,
  maxBars,
  type ChartBar
} from '../../../../shared/rpc-contract/chart-params'

export type ParsedPriceSeriesResult =
  | { ok: true; symbol: string; bars: ChartBar[] }
  | { ok: false; error: string }

function csv(text: string) {
  const [header, ...lines] = text.split(/\r?\n/).filter((line) => line.trim())
  const keys = header.split(',').map((k) => k.trim().toLowerCase())
  return lines.map((line) => {
    const values = line.split(',').map((s) => s.trim())
    return Object.fromEntries(keys.map((key, i) => [key, values[i]]))
  })
}

export function parseLocalPriceSeries(fileName: string, text: string): ParsedPriceSeriesResult {
  const symbol =
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[^A-Za-z0-9._-]/g, '')
      .toUpperCase()
      .slice(0, 16) || 'CUSTOM'
  try {
    const trimmed = text.trim()
    const parsed: unknown =
      trimmed.startsWith('[') || trimmed.startsWith('{') ? JSON.parse(trimmed) : csv(trimmed)
    const rows = parsed && typeof parsed === 'object' && 'bars' in parsed ? parsed.bars : parsed
    if (!Array.isArray(rows) || !rows.length || rows.length > maxBars) {
      return {
        ok: false,
        error: translate(
          'investment.chart.expected',
          'Expected 1–10,000 daily rows with date and close.'
        )
      }
    }
    const bars: ChartBar[] = []
    for (const row of rows) {
      const date = row?.date
      const timestamp =
        typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : Number.NaN
      const value = (key: string) => {
        const n: unknown = row?.[key]
        return n == null || n === '' ? undefined : typeof n === 'string' && n.trim() ? Number(n) : n
      }
      const result = ChartBarSchema.safeParse({
        timestamp,
        open: value('open'),
        high: value('high'),
        low: value('low'),
        close: value('close'),
        volume: value('volume')
      })
      if (
        !result.success ||
        new Date(timestamp).toISOString().slice(0, 10) !== date ||
        timestamp <= (bars.at(-1)?.timestamp ?? -1)
      ) {
        return {
          ok: false,
          error: translate(
            'investment.chart.badRow',
            'Invalid row {{row}}. Use ascending YYYY-MM-DD dates and close or complete OHLC values.',
            { row: bars.length + 1 }
          )
        }
      }
      bars.push(result.data)
    }
    return { ok: true, symbol, bars }
  } catch {
    return { ok: false, error: translate('investment.chart.badFile', 'Invalid daily CSV or JSON.') }
  }
}
