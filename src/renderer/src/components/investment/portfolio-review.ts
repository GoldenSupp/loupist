import type { Book, PortfolioTotal, Proposal } from '../../../../shared/loupist/portfolio'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

const BOOK_ID_RE = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/

export function slugifyPortfolioBookId(name: string, existingIds: readonly string[]): string {
  const taken = new Set(existingIds)
  let base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
  if (!BOOK_ID_RE.test(base)) {
    base = `book-${createNonSecureContextUuid().slice(0, 8)}`
  }
  if (!taken.has(base)) {
    return base
  }
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) {
    suffix++
  }
  return `${base}-${suffix}`
}

export function formatPortfolioTotals(
  rows: readonly PortfolioTotal[],
  locale: string
): string | null {
  if (!rows.length) {
    return null
  }
  const byGroup = new Map<string, string[]>()
  for (const row of rows) {
    const key = row.currency || row.unit
    const bucket = byGroup.get(key)
    if (bucket) {
      bucket.push(row.amount.value)
    } else {
      byGroup.set(key, [row.amount.value])
    }
  }
  return [...byGroup.entries()]
    .map(([unitLabel, values]) => `${exactTotal(values, locale)} ${unitLabel}`.trim())
    .join(' · ')
}

export function isValidPortfolioBookId(value: string): boolean {
  return BOOK_ID_RE.test(value)
}

export function exactTotal(values: string[], locale: string) {
  const scale = 127
  let sum = 0n
  for (const value of values) {
    const [whole, fraction = ''] = value.split('.')
    sum += BigInt(`${whole}${fraction.padEnd(scale, '0')}`)
  }
  const magnitude = sum < 0n ? -sum : sum
  const precision = 10n ** 119n
  const unit = 100000000n
  const rounded = (magnitude + precision / 2n) / precision
  const format = new Intl.NumberFormat(locale)
  const decimal = format.formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.'
  const fraction = (rounded % unit).toString().padStart(8, '0').replace(/0+$/, '')
  if (magnitude > 0n && magnitude < precision) {
    return `${sum < 0n ? '> −' : '< '}0${decimal}00000001`
  }
  return `${sum < 0n ? '−' : ''}${format.format(rounded / unit)}${fraction ? decimal + fraction : ''}`
}

export function proposalDiff(proposal: Proposal, prior?: Book) {
  const rows: { field: string; before: string; after: string }[] = []
  function add(field: string, before: unknown, after: unknown) {
    rows.push({ field, before: JSON.stringify(before) ?? '—', after: JSON.stringify(after) ?? '—' })
  }
  for (const key of ['stream', 'seq', 'observedUs'] as const) {
    add(key, prior?.[key], proposal.frame[key])
  }
  const before = new Map(proposal.before.map((row) => [row.positionId, row]))
  const after = new Map(proposal.after.map((row) => [row.positionId, row]))
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(id)
    const next = after.get(id)
    for (const key of [
      'name',
      'market',
      'assetId',
      'currency',
      'unit',
      'isCash',
      'quantity',
      'valuation',
      'quote',
      'costBasis',
      'unrealizedPnl'
    ] as const) {
      const a = previous?.[key]
      const b = next?.[key]
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        add(`${JSON.stringify(id)} · ${key}`, a, b)
      }
    }
  }
  return rows
}
