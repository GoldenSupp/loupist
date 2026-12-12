import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { getDefaultSettings } from '../../shared/orca-profiles/constants'
import {
  resolveConsent,
  isBeforeSharingResumed,
  telemetryAtLaunch,
  telemetryWithOptIn
} from './consent'

const ENV = [
  'DO_NOT_TRACK',
  'ORCA_TELEMETRY_DISABLED',
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'TRAVIS',
  'BUILDKITE',
  'JENKINS_URL',
  'TEAMCITY_VERSION'
]
const settings = (telemetry: GlobalSettings['telemetry']): GlobalSettings => ({
  ...getDefaultSettings('/home'),
  telemetry
})
// Local noon keeps the local calendar day stable in any time zone.
const noon = (day: number) => new Date(2026, 10, day, 12)

afterEach(() => vi.unstubAllEnvs())

describe('sharing resumed day', () => {
  it('preserves opt-ins without resuming sharing on launch, toggle or removal of DO_NOT_TRACK', () => {
    for (const name of ENV) {
      vi.stubEnv(name, '')
    }
    let t: GlobalSettings['telemetry'] = {
      optedIn: true,
      installId: 'i',
      existedBeforeTelemetryRelease: false
    }
    const disabled = { effective: 'disabled', reason: 'orca_disabled' }
    expect(resolveConsent(settings(t))).toEqual(disabled)
    t = telemetryAtLaunch(settings(t), noon(19)) ?? t
    expect(t).toMatchObject({ sharingWasOff: true, optedIn: true, installId: 'i' })
    expect(t.sharingResumedDay).toBeUndefined()
    expect(telemetryAtLaunch(settings(t), noon(19))).toBeNull()

    vi.stubEnv('DO_NOT_TRACK', '1')
    t = telemetryAtLaunch(settings(t), noon(20)) ?? t
    t = telemetryWithOptIn(settings({ ...t, optedIn: false }), true, noon(21))
    vi.stubEnv('DO_NOT_TRACK', '')
    expect(telemetryAtLaunch(settings(t), noon(23))).toBeNull()
    expect(resolveConsent(settings(t))).toEqual(disabled)
    expect(t.sharingWasOff).toBe(true)
    expect(telemetryAtLaunch(settings(t), noon(24))).toBeNull()

    t = telemetryWithOptIn(settings(t), false, noon(25))
    expect(t.optedIn).toBe(false)
    t = telemetryWithOptIn(settings(t), true, noon(26))
    expect(t).toMatchObject({
      optedIn: true,
      installId: 'i',
      sharingWasOff: true,
      sharingResumedDay: '2026-11-26'
    })
    expect(resolveConsent(settings(t))).toEqual(disabled)
    expect(isBeforeSharingResumed(t, '2026-11-27')).toBe(true)
    expect(isBeforeSharingResumed(t, '2026-11-28')).toBe(false)
  })
})
