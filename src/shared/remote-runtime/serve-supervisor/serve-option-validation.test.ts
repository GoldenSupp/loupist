import { describe, expect, it } from 'vitest'
import { isLoopbackBindHost } from '../orcad-lifecycle/orcad-bind-address'
import { getServeOptionValidationError } from './serve-option-validation'

const BASE_MOBILE_PAIRING_OPTIONS = {
  noPairing: false,
  mobilePairing: true,
  recipeJson: false,
  projectRoot: null
} as const

describe('getServeOptionValidationError mobilePairing bind', () => {
  it('refuses mobile pairing even when the network interface would be reachable', () => {
    for (const bind of [undefined, 'localhost', '0.0.0.0', '::', '192.168.1.10']) {
      expect(getServeOptionValidationError({ ...BASE_MOBILE_PAIRING_OPTIONS, bind })).toBe(
        'Mobile companion access is disabled in Loupist.'
      )
      expect(
        getServeOptionValidationError({
          ...BASE_MOBILE_PAIRING_OPTIONS,
          mobilePairing: false,
          bind
        })
      ).toBeNull()
    }
  })

  it('recognizes loopback including expanded IPv6 and IPv4-mapped spellings', () => {
    for (const bind of [
      '127.0.0.1',
      '127.5.5.5',
      '::1',
      '0:0:0:0:0:0:0:1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      'localhost'
    ]) {
      expect(isLoopbackBindHost(bind)).toBe(true)
    }
  })

  it('distinguishes network interfaces and wildcards from loopback', () => {
    for (const bind of ['0.0.0.0', '::', '192.168.1.10', '100.64.0.1', 'fd7a:115c:a1e0::1']) {
      expect(isLoopbackBindHost(bind)).toBe(false)
    }
  })
})
