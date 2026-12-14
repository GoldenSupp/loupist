import { it, expect } from 'vitest'
import {
  loadWindowsSecurity,
  resetWindowsSecurityLoadForTests,
  setWindowsSecurityForTests
} from './windows-security-addon'
import { createFakeWindowsSecurity } from './windows-security-addon.test-fixture'

it('fails closed when the wrapper exposes pinPath but the installed binary does not', () => {
  const addon = createFakeWindowsSecurity()
  addon.pinPath = () => null
  addon.hasNativeExport = (name) => name !== 'pinPath'
  setWindowsSecurityForTests(addon)
  try {
    const security = loadWindowsSecurity()
    if ('error' in security) {
      throw new Error(security.error)
    }
    expect(() => security.addon.pinPath?.('C:\\synthetic', true, false)).toThrow(
      'Windows path protection unavailable'
    )
  } finally {
    resetWindowsSecurityLoadForTests()
  }
})
