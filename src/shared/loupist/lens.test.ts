import { expect, test } from 'vitest'
import { compareFigures, type Figure } from './lens'

const labels = [
  'Revenue',
  '매출액',
  '売上高',
  '营业收入',
  '營業收入',
  'Ingresos',
  'Umsatz',
  'Chiffre d’affaires'
]
function reading(label: string, i: number): Figure {
  const revisionId = String(i).repeat(64)
  const excerpt = String(i + 10)
  return {
    revisionId,
    fromId: String(i),
    from: String(i),
    toId: null,
    to: excerpt,
    relation: 'revenue',
    title: label,
    excerpt,
    recordedAt: '2026-01-01T00:00:00Z',
    authorityRank: 40,
    originTaintJson: ['custom_connection'],
    contested: false,
    historical: false,
    score: 1,
    citation: {
      revisionId,
      byteStart: 0,
      byteEnd: 2,
      selectedDigest: revisionId,
      cell: {
        sourceDigest: revisionId,
        byteStart: 80,
        byteEnd: 82,
        row: 2,
        pointer: 'value',
        label,
        shareClass: 'ordinary'
      }
    },
    observation: {
      version: 1,
      complete: true,
      measurement: {
        assetId: String(i),
        metric: 'revenue',
        startUs: 0,
        endUs: 1000,
        basis: 'IFRS',
        measurementScope: 'group',
        unit: 'money',
        denomination: { currency: 'USD' }
      },
      value: { value: excerpt, scale: 0 }
    }
  }
}

test('two through eight peers retain source cells across languages and never cross dimensions', () => {
  const figures = labels.map(reading)
  const peers = figures.map((h) => h.fromId)
  for (let n = 2; n <= 8; n++) {
    const ids = peers.slice(0, n)
    const rows = compareFigures(ids, figures.toReversed())
    expect(rows).toHaveLength(1)
    expect(rows[0].cells.map((cell) => cell[0].citation.cell?.label)).toEqual(labels.slice(0, n))
    expect(rows[0].cells[0][0]).toMatchObject({
      excerpt: '10',
      authorityRank: 40,
      citation: { revisionId: '0'.repeat(64), cell: { byteStart: 80, byteEnd: 82 } }
    })
  }
  for (const invalid of [['0'], ['0', '0'], [...peers, '8']]) {
    expect(() => compareFigures(invalid, figures)).toThrow('invalid_peers')
  }
  for (const delta of [
    { metric: 'adjusted:revenue' },
    { metric: 'non-gaap:revenue' },
    { basis: 'GAAP' },
    { startUs: 1 },
    { endUs: 999 },
    { measurementScope: 'parent' },
    { unit: 'per_share' },
    { denomination: { currency: 'EUR' } }
  ]) {
    const other = reading('Revenue', 1)
    Object.assign(other.observation.measurement, delta)
    expect(compareFigures(['0', '1'], [figures[0], other])).toEqual([])
  }
  figures[1].citation.cell!.shareClass = 'ADR'
  expect(compareFigures(['0', '1'], figures)).toEqual([])
})
