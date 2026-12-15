import { expect, it } from 'vitest'
import { exactTotal, proposalDiff } from './portfolio-review'
import { portfolioFrame, position } from '../../../../shared/rpc-contract/loupist-params'

it('adds exact signed quantities before formatting below the display threshold', () => {
  expect(exactTotal(['9007199254740993', '-9007199254740992'], 'en')).toBe('1')
  expect(exactTotal(['0.000000001'], 'en')).toBe('< 0.00000001')
  expect(exactTotal(['-0.1', '0.10'], 'en')).toBe('0')
})
it('exposes a valuation-only change with measurement and frame clocks', () => {
  const before = position.parse({
    positionId: 'A',
    name: 'A',
    unit: 'shares',
    quantity: { value: '1', scale: 0 }
  })
  const after = {
    ...before,
    valuation: { amount: { value: '9999', scale: 0 }, observedUs: 9, unit: 'USD', currency: 'USD' }
  }
  const frame = portfolioFrame.parse({
    schema: 'portfolio.v1',
    kind: 'snapshot',
    complete: true,
    book: 'x',
    stream: 'source',
    baseRevision: 1,
    seq: 2,
    observedUs: 10,
    holdings: [after]
  })
  const diff = proposalDiff(
    { id: 'test', digest: '', expires: 1, frame, before: [before], after: [after] },
    {
      book: 'x',
      name: 'Example',
      mode: 'paper',
      revision: 1,
      stale: false,
      positions: [before],
      stream: 'source',
      seq: 1,
      observedUs: 8
    }
  )
  expect(diff.map((row) => row.field)).toEqual(['stream', 'seq', 'observedUs', '"A" · valuation'])
  expect(diff[3].after).toContain('9999')
})
