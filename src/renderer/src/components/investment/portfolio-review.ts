import type { Book, PortfolioTotal, Proposal } from '../../../../shared/loupist/portfolio'

const BOOK_ID_RE = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/

export function slugifyPortfolioBookId(
  name: string,
  existingIds: readonly string[],
  fallback: string
): string {
  const taken = new Set(existingIds)
  let base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
  if (!BOOK_ID_RE.test(base)) {
    base = fallback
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

type Amount = Pick<PortfolioTotal, 'currency' | 'unit' | 'amount'>

export function portfolioUnit({ currency, unit }: Pick<Amount, 'currency' | 'unit'>): string {
  return currency && currency !== unit ? `${unit} (${currency})` : unit
}

export function formatPortfolioAmount(row: Amount, locale: string): string {
  return `${exactTotal([row.amount.value], locale)} ${portfolioUnit(row)}`
}

export function formatPortfolioTotals(
  rows: readonly (Amount | null | undefined)[],
  locale: string
) {
  const groups = new Map<string, { label: string; values: string[] }>()
  let covered = 0
  for (const row of rows) {
    if (!row) {
      continue
    }
    const key = JSON.stringify([row.currency, row.unit])
    const group = groups.get(key) ?? { label: portfolioUnit(row), values: [] }
    group.values.push(row.amount.value)
    groups.set(key, group)
    covered++
  }
  const totals = Array.from(groups, ([id, { label, values }]) => ({
    id,
    text: `${exactTotal(values, locale)} ${label}`
  }))
  return { totals, covered, count: rows.length }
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
