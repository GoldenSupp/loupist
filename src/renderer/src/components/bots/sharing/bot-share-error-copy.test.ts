import { describe, expect, it } from 'vitest'
import { botErrorMessage } from '../bot-presentation'
import { botShareErrorCode, botShareErrorMessage } from './bot-share-error-copy'

describe('botShareErrorCode', () => {
  it.each([
    'bot_share_unreachable',
    'bot-package-newer-schema',
    'bot_share_package_invalid',
    'bot_share_unavailable',
    'bot_share_link_stopped'
  ])('recovers %s from a wrapped host failure', (code) => {
    const failure = new Error(`Remote request failed: ${code}`)
    expect(botShareErrorCode(failure)).toBe(code)
    expect(botShareErrorMessage(failure)).not.toBe(botErrorMessage(failure))
  })

  it('keeps sharer-side and unknown errors on their existing behavior', () => {
    // Sharer-side prepare/publish failures (e.g. a 5 MB memory note or network error) must not show receive copy.
    for (const cause of [
      new Error('skill-package-file-size-limit'),
      new Error('bot-package-path-not-allowed'),
      new TypeError('fetch failed'),
      new Error('net::ERR_PROXY_CONNECTION_FAILED'),
      new Error('unexpected failure'),
      null
    ]) {
      expect(botShareErrorCode(cause)).toBeNull()
      expect(botShareErrorMessage(cause)).toBe(botErrorMessage(cause))
    }
  })
})
