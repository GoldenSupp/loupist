import type { Book, PortfolioSummary, PortfolioTotal } from '../../../shared/loupist/portfolio'

function totals(rows: Book['positions'], field: 'valuation' | 'unrealizedPnl'): PortfolioTotal[] {
  const groups = new Map<
    string,
    { currency: string | null; unit: string; sum: bigint; scale: number; count: number }
  >()
  for (const row of rows) {
    const value = row[field]
    if (!value) {
      continue
    }
    const { currency, unit, amount } = value
    const key = JSON.stringify([currency, unit])
    const group = groups.get(key) ?? { currency, unit, sum: 0n, scale: 0, count: 0 }
    const scale = Math.max(group.scale, amount.scale)
    group.sum =
      group.sum * 10n ** BigInt(scale - group.scale) +
      BigInt(amount.value.replace('.', '')) * 10n ** BigInt(scale - amount.scale)
    group.scale = scale
    group.count++
    groups.set(key, group)
  }
  return Array.from(groups.values(), ({ currency, unit, sum, scale, count }) => {
    const digits = (sum < 0n ? -sum : sum).toString().padStart(scale + 1, '0')
    const value =
      (sum < 0n ? '-' : '') +
      (scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits)
    return { currency, unit, amount: { value, scale }, count }
  })
}

export function summarize({ positions, ...head }: Book): PortfolioSummary {
  return {
    ...head,
    positionCount: positions.length,
    valuation: totals(positions, 'valuation'),
    unrealizedPnl: totals(positions, 'unrealizedPnl')
  }
}
