import { translate } from '@/i18n/i18n'
import type { SamplePriceBar } from './sample-research-data'

export type ParsedPriceSeriesResult =
  | { ok: true; symbol: string; bars: SamplePriceBar[] }
  | { ok: false; error: string }

/** Parses a local CSV or JSON price series (date + close required), rejecting malformed rows. */
export function parseLocalPriceSeries(fileName: string, text: string): ParsedPriceSeriesResult {
  const baseSymbol =
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[^A-Za-z0-9._-]/g, '')
      .toUpperCase()
      .slice(0, 16) || 'CUSTOM'
  const trimmed = text.trim()
  if (!trimmed) {
    return { ok: false, error: translate('investment.chart.err.empty', 'File is empty.') }
  }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      const rawRows: unknown[] | null = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && 'bars' in parsed && Array.isArray(parsed.bars)
          ? parsed.bars
          : null
      if (!rawRows || rawRows.length === 0) {
        return {
          ok: false,
          error: translate(
            'investment.chart.err.jsonArray',
            'JSON must contain an array of { date, close } rows.'
          )
        }
      }
      const bars: SamplePriceBar[] = []
      const seenDates = new Set<string>()
      for (let i = 0; i < rawRows.length; i += 1) {
        const entry = rawRows[i]
        if (!entry || typeof entry !== 'object') {
          return {
            ok: false,
            error: translate(
              'investment.chart.err.expectedObject',
              'Invalid row {{row}}: expected object.',
              { row: i + 1 }
            )
          }
        }
        const dateVal = 'date' in entry ? entry.date : undefined
        const closeVal = 'close' in entry ? entry.close : undefined
        const openVal = 'open' in entry ? entry.open : undefined
        const highVal = 'high' in entry ? entry.high : undefined
        const lowVal = 'low' in entry ? entry.low : undefined
        const volumeVal = 'volume' in entry ? entry.volume : undefined
        const date = typeof dateVal === 'string' ? dateVal.trim() : ''
        const close = Number(closeVal)
        if (!date || !Number.isFinite(close) || close <= 0) {
          return {
            ok: false,
            error: translate(
              'investment.chart.err.invalidRow',
              'Invalid row {{row}}: date and positive close required.',
              { row: i + 1 }
            )
          }
        }
        if (seenDates.has(date)) {
          return {
            ok: false,
            error: translate(
              'investment.chart.err.duplicateDate',
              'Duplicate date on row {{row}}: {{date}}',
              { row: i + 1, date }
            )
          }
        }
        seenDates.add(date)
        bars.push({
          date,
          open: Number.isFinite(Number(openVal)) ? Number(openVal) : close,
          high: Number.isFinite(Number(highVal)) ? Number(highVal) : close,
          low: Number.isFinite(Number(lowVal)) ? Number(lowVal) : close,
          close,
          volume: Number.isFinite(Number(volumeVal)) ? Number(volumeVal) : 0
        })
      }
      return { ok: true, symbol: baseSymbol, bars }
    } catch {
      return {
        ok: false,
        error: translate('investment.chart.err.malformedJson', 'Malformed JSON price file.')
      }
    }
  }
  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0)
  if (lines.length < 2) {
    return {
      ok: false,
      error: translate(
        'investment.chart.err.csvMinRows',
        'CSV requires a header row and at least one data row.'
      )
    }
  }
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase())
  const dateIdx = headers.indexOf('date')
  const closeIdx = headers.indexOf('close')
  if (dateIdx === -1 || closeIdx === -1) {
    return {
      ok: false,
      error: translate(
        'investment.chart.err.csvColumns',
        'CSV header must include date and close columns.'
      )
    }
  }
  const openIdx = headers.indexOf('open')
  const highIdx = headers.indexOf('high')
  const lowIdx = headers.indexOf('low')
  const volIdx = headers.indexOf('volume')
  const bars: SamplePriceBar[] = []
  const seenDates = new Set<string>()
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((c) => c.trim())
    const date = cols[dateIdx] ?? ''
    const close = Number(cols[closeIdx])
    if (!date || !Number.isFinite(close) || close <= 0) {
      return {
        ok: false,
        error: translate(
          'investment.chart.err.invalidCsvRow',
          'Invalid CSV row {{row}}: date and positive close required.',
          { row: i + 1 }
        )
      }
    }
    if (seenDates.has(date)) {
      return {
        ok: false,
        error: translate(
          'investment.chart.err.duplicateCsvDate',
          'Duplicate date on CSV row {{row}}: {{date}}',
          { row: i + 1, date }
        )
      }
    }
    seenDates.add(date)
    const open =
      openIdx !== -1 && Number.isFinite(Number(cols[openIdx])) ? Number(cols[openIdx]) : close
    const high =
      highIdx !== -1 && Number.isFinite(Number(cols[highIdx])) ? Number(cols[highIdx]) : close
    const low =
      lowIdx !== -1 && Number.isFinite(Number(cols[lowIdx])) ? Number(cols[lowIdx]) : close
    const volume = volIdx !== -1 && Number.isFinite(Number(cols[volIdx])) ? Number(cols[volIdx]) : 0
    bars.push({ date, open, high, low, close, volume })
  }
  return { ok: true, symbol: baseSymbol, bars }
}
