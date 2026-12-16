import { afterEach, describe, expect, it } from 'vitest'
import { setMainHttpClient } from '../../network/http-client'
import { postFeedback } from './feedback-request'

describe('postFeedback', () => {
  afterEach(() => {
    setMainHttpClient(null)
  })

  it('rejects feedback before any data can leave the desktop', async () => {
    const outbound: string[] = []
    setMainHttpClient({
      proxySession: () => null,
      fetch: async (url) => {
        outbound.push(url)
        return new Response('{"ok":true}', { status: 200 })
      }
    })

    await expect(
      postFeedback('https://feedback.invalid/submit', {
        feedback: 'The diff card shows a stray line number.',
        submissionType: 'feedback',
        githubLogin: null,
        githubEmail: null,
        appVersion: '0.0.0-test',
        platform: 'darwin',
        osRelease: '23.0.0',
        arch: 'arm64'
      })
    ).rejects.toThrow()
    expect(outbound).toEqual([])
  })
})
