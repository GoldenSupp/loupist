import { expect, it } from 'vitest'
import { worldSummary } from './world-summary'

it('preserves the exact proposal and only cites a valid passage', () => {
  const id = '57b246aa-b466-4442-b549-3958af673ec3'
  const raw = ` { "from":"A","relation":"owns","to":"B","source":"1. A owns B.","start":3,"end":11,"title":"Filing","previousRevisionId":"${'b'.repeat(
    64
  )}" }`
  expect(worldSummary(raw, id)).toEqual({
    from: 'A',
    relation: 'owns',
    to: 'B',
    excerpt: 'A owns B',
    title: 'Filing',
    revision: 'b'.repeat(64),
    raw
  })
  expect(worldSummary(raw.replace('11', '20'), id)).toBeUndefined()
  expect(worldSummary('legacy draft', id)).toBeUndefined()
})
