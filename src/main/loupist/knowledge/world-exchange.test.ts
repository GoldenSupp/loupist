import { createHash } from 'node:crypto'
import { it, expect } from 'vitest'
import { editSchema } from '../world/validation'
import { decodeWorldBundle } from './world-exchange'

it('rejects private and signed source URLs on write and on import even with a valid digest', () => {
  const source = 'Aster supplies Beryl'
  const publicUrl = 'https://example.org/home/investors?company=005930'
  for (const url of [
    publicUrl,
    `https://example.org/${'f'.repeat(64)}`,
    'file:///Users/a/private.pdf',
    'C:\\data\\local.csv',
    'http://127.1/data',
    'http://[::ffff:7f00:1]/',
    'http://db.local./',
    'https://user:secret@example.org/',
    'https://example.org/?file=%2FUsers%2Fuser%2Fprivate.pdf',
    'https://example.org/report?X-Amz-Signature=abc',
    'https://example.org/?k=123&%73ig=private',
    'https://example.org/#access_token=private'
  ]) {
    const edit = {
      op: 'save',
      requestId: '57b246aa-b466-4442-b549-3958af673ec3',
      reviewed: true,
      available: true,
      source,
      start: 0,
      end: source.length,
      title: 'Report',
      url,
      from: 'Aster',
      relation: 'supplies',
      to: 'Beryl'
    }
    expect(editSchema.safeParse(edit).success, url).toBe(url === publicUrl)
    const payload = {
      entities: [{ key: 'a', name: 'Aster' }],
      facts: [
        {
          from: 'a',
          title: 'Report',
          url,
          excerpt: source,
          recordedAt: '2025-01-01T00:00:00Z',
          relation: 'supplies',
          object: 'Beryl'
        }
      ],
      observations: []
    }
    const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
    const bundle = JSON.stringify({ format: 'loupist.world.v1', sha256, payload })
    if (url === publicUrl) {
      expect(decodeWorldBundle(bundle).facts[0].url).toBe(publicUrl)
    } else {
      expect(() => decodeWorldBundle(bundle), url).toThrow('invalid_world_bundle')
    }
  }
})
