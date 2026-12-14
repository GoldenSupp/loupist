import { expect, it } from 'vitest'
import { disclose, discloseProjection } from './disclosure'

it('withholds derived prose for mixed and unknown origins even at high authority', () => {
  const row = {
    revisionId: 'a'.repeat(64),
    recordedAt: '2026-01-01T00:00:00Z',
    current: true,
    available: true,
    title: 'secret',
    source: 'secret',
    from: 'secret',
    relation: 'secret',
    to: 'secret',
    start: 0,
    end: 6
  }
  for (const origins of [undefined, [], ['other'], ['clean', 'custom_connection']]) {
    expect(disclose(row, origins, false)).toEqual({
      revisionId: row.revisionId,
      current: true,
      available: true,
      recordedAt: row.recordedAt
    })
    expect(discloseProjection({ findings: [row] }, origins && { a: origins }, false, '1')).toEqual({
      revision: '1',
      restricted: true
    })
  }
  expect(disclose(row, ['third_party_text'], false)).toMatchObject({
    data: expect.stringContaining('<<<UNTRUSTED_WORLD_DATA>>>')
  })
})
