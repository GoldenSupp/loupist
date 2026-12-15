import { createHash } from 'node:crypto'
import { parseTree, type ParseError } from 'jsonc-parser'
import {
  importPreview,
  type ImportPreview,
  type StructuredInput
} from '../../../shared/loupist/import'
import { maxBars } from '../../../shared/rpc-contract/chart-params'

type Row = Record<string, string>
const fields = new Set([
  'symbol',
  'currency',
  'venue',
  'timestamp',
  'date',
  'open',
  'high',
  'low',
  'volume',
  'price',
  'last',
  'close'
])

function row(entries: [string, unknown][]): Row | undefined {
  const result: Row = {}
  for (const [name, raw] of entries) {
    const key = name.trim().toLowerCase()
    const value = raw === null && ['open', 'low', 'high', 'volume'].includes(key) ? '' : raw
    if (
      !fields.has(key) ||
      Object.hasOwn(result, key) ||
      (typeof value !== 'string' && typeof value !== 'number')
    ) {
      return
    }
    result[key] = String(value).trim()
  }
  return result
}

function records(text: string) {
  if (/^[{[]/.test(text)) {
    const errors: ParseError[] = []
    const root = parseTree(text, errors, { disallowComments: true })
    if (!root || errors.length) {
      return
    }
    const rows = root.type === 'array' ? root.children : [root]
    if (!rows || rows.length > maxBars) {
      return
    }
    return rows.map((node) =>
      node.type === 'object' && node.children
        ? row(node.children.map((field) => [field.children?.[0].value, field.children?.[1].value]))
        : undefined
    )
  }
  const lines = text.split(/\r?\n/)
  if (lines.length > maxBars + 1) {
    return
  }
  const cells = (line: string) =>
    line.split(',').map((cell) => cell.trim().replace(/^"([^"]*)"$/u, '$1'))
  const header = cells(lines.shift()!)
  if (!header.some((name) => /^(close|price|last)$/i.test(name))) {
    return
  }
  return lines.map((line) => {
    const values = cells(line)
    return values.length === header.length
      ? row(header.map((key, i) => [key, values[i]]))
      : undefined
  })
}

function numeric(text: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : Number.NaN
}

export function priceImport(input: StructuredInput, digest: string) {
  const rows = records(input.raw.trim())
  const first = rows?.[0]
  if (!rows || !first?.symbol || !/^[a-z0-9.:_/-]{1,48}$/i.test(first.symbol)) {
    return
  }
  const daily = 'date' in first
  const bars: NonNullable<ImportPreview['batch']['chart']>['bars'] = []
  let previous = -1
  for (const entry of rows) {
    if (
      !entry ||
      entry.symbol !== first.symbol ||
      entry.currency !== first.currency ||
      entry.venue !== first.venue ||
      'date' in entry !== daily ||
      'timestamp' in entry === daily
    ) {
      return
    }
    const prices = ['close', 'last', 'price'].filter((key) => key in entry)
    if (prices.length !== 1) {
      return
    }
    const timestamp = daily ? Date.parse(`${entry.date}T00:00:00Z`) : numeric(entry.timestamp)
    if (
      !Number.isSafeInteger(timestamp) ||
      timestamp <= previous ||
      timestamp % 60000 ||
      timestamp > 8640000000000000 ||
      (daily && new Date(timestamp).toISOString().slice(0, 10) !== entry.date)
    ) {
      return
    }
    previous = timestamp
    bars.push({
      timestamp,
      close: numeric(entry[prices[0]]),
      ...(entry.open ? { open: numeric(entry.open) } : {}),
      ...(entry.low ? { low: numeric(entry.low) } : {}),
      ...(entry.high ? { high: numeric(entry.high) } : {}),
      ...(entry.volume ? { volume: numeric(entry.volume) } : {})
    })
  }
  const batch = {
    digest,
    authorityRank: input.rank ?? 10,
    originTaintJson: '["custom_connection"]',
    figures: [],
    identityReview: [],
    blocks: [],
    chart: { symbol: first.symbol, tf: daily ? '1D' : '1m', bars }
  }
  const review = createHash('sha256')
    .update(JSON.stringify([input.connector, batch]))
    .digest('hex')
  return importPreview.safeParse({ batch, review, conflicts: [] }).data
}
