import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRawManagedPolicy } from '../../../../shared/orca-profiles/orca-managed-policy'
import {
  resetManagedPolicyStateForTests,
  setManagedPolicyStateForTests
} from '../../../orca-profiles/managed-policy/managed-policy-state'
import {
  checkRemoteServerUpdater,
  configureRemoteServerUpdater,
  getRemoteServerUpdaterSnapshot,
  downloadRemoteServerUpdater,
  isRemoteServerUpdaterConfigured,
  installRemoteServerUpdater,
  resetRemoteServerUpdaterForTests
} from './remote-server-updater'

describe('getRemoteServerUpdaterSnapshot', () => {
  // Why: shared-worker files run earlier in this module cache can leave an unavailable reason or adapter behind.
  beforeEach(resetRemoteServerUpdaterForTests)
  afterEach(() => {
    resetRemoteServerUpdaterForTests()
    resetManagedPolicyStateForTests()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('keeps the desktop updater unavailable without even loading the registered adapter', async () => {
    vi.stubEnv('ORCA_APP_VERSION', '1.4.282')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const missingChunk = vi.fn((): never => {
      throw new Error("Cannot find module './updater-service-BMknU-zq.js'")
    })
    configureRemoteServerUpdater(
      {
        getSnapshot: missingChunk,
        check: missingChunk,
        download: missingChunk,
        install: missingChunk
      },
      'interactive'
    )

    await expect(getRemoteServerUpdaterSnapshot('rt_live')).resolves.toEqual({
      appVersion: '1.4.282',
      runtimeId: 'rt_live',
      support: {
        installMode: 'unsupported-headless-serve',
        automatic: false,
        reason: 'updater-unavailable'
      },
      status: { state: 'idle' }
    })
    await expect(getRemoteServerUpdaterSnapshot('rt_live')).resolves.toMatchObject({
      support: { reason: 'updater-unavailable' }
    })
    expect(warn).not.toHaveBeenCalled()
    expect(missingChunk).not.toHaveBeenCalled()
    expect(isRemoteServerUpdaterConfigured()).toBe(false)
  })

  it('rejects remote actions with no machine policy, update keys or invalid policy', async () => {
    const snapshot = {
      appVersion: '1.4.280',
      runtimeId: 'rt_1',
      support: {
        installMode: 'supervised-headless-serve' as const,
        automatic: true,
        reason: 'available' as const
      },
      status: { state: 'idle' as const }
    }
    const installResult = {
      accepted: true as const,
      fromVersion: '1.4.280',
      targetVersion: '1.4.290-rc.1',
      runtimeId: 'rt_1'
    }
    configureRemoteServerUpdater(
      {
        getSnapshot: () => snapshot,
        check: () => snapshot,
        download: () => snapshot,
        install: () => installResult
      },
      'supervised-headless-serve'
    )

    const expectUnavailable = async () => {
      expect(isRemoteServerUpdaterConfigured()).toBe(false)
      await expect(getRemoteServerUpdaterSnapshot('rt_1')).resolves.toMatchObject({
        runtimeId: 'rt_1',
        support: { automatic: false, reason: 'updater-unavailable' },
        status: { state: 'idle' }
      })
      await expect(
        checkRemoteServerUpdater('rt_1', { targetTag: 'v1.4.290-rc.1' })
      ).rejects.toThrow('remote_update_manual_required')
      await expect(downloadRemoteServerUpdater('rt_1')).rejects.toThrow(
        'remote_update_manual_required'
      )
      await expect(
        installRemoteServerUpdater('rt_1', { expectedVersion: '1.4.290-rc.1' })
      ).rejects.toThrow('remote_update_manual_required')
    }
    await expectUnavailable()
    setManagedPolicyStateForTests(
      parseRawManagedPolicy(
        {
          requireSignIn: true,
          disableUpdates: true,
          updateChannel: 'stable',
          minimumVersion: '1.4.295',
          updateDelayDays: 30
        },
        'linux-etc'
      )
    )
    await expectUnavailable()

    setManagedPolicyStateForTests({
      status: 'invalid',
      source: 'linux-etc',
      error: 'malformed policy'
    })
    await expectUnavailable()
  })
})
