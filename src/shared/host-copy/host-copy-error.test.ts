import { describe, expect, it } from 'vitest'
import { HOST_ACCOUNT_SIGN_IN_FAILURE_COPY } from '../agent-accounts/host-account-sign-in-types'
import { HOST_COPY } from './host-copy'
import { HostCopyError, hostCopyDataCode } from './host-copy-error'

describe('HostCopyError', () => {
  it('fills params in one pass, so a param holding a slot stays verbatim', () => {
    const error = new HostCopyError('skillSourceRepo', { name: '{{name}} & co' })
    expect(error.message).toBe('Repo {{name}} & co')
    expect(error.data).toEqual({
      hostCopy: { code: 'skillSourceRepo', params: { name: '{{name}} & co' } }
    })
    expect(new HostCopyError('skillSourceRepo').message).toBe('Repo {{name}}')
  })

  it('reads a code only from a well-formed data.hostCopy', () => {
    expect(hostCopyDataCode(new HostCopyError('antigravityKeychainDenied').data)).toBe(
      'antigravityKeychainDenied'
    )
    for (const data of [undefined, null, 'x', {}, { hostCopy: null }, { hostCopy: { code: 1 } }]) {
      expect(hostCopyDataCode(data)).toBeNull()
    }
  })

  it('keeps family codes apart from the sign-in failure codes sharing errorCode', () => {
    const shared = Object.keys(HOST_COPY).filter((code) =>
      Object.hasOwn(HOST_ACCOUNT_SIGN_IN_FAILURE_COPY, code)
    )
    expect(shared).toEqual([])
  })
})
