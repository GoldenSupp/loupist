// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  redeem: vi.fn(),
  openSettingsTarget: vi.fn(),
  openSettingsPage: vi.fn()
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/connector-connect-state', () => ({ redeemConnectorLink: mocks.redeem }))
vi.mock('@/lib/connector-setup-open', () => ({ isConnectorSetupOpen: () => false }))
vi.mock('@/lib/bot-access-requests', () => ({ watchAccessRequests: () => () => {} }))
vi.mock('../../store', () => ({
  useAppStore: {
    getState: () => ({
      workspaceSessionReady: true,
      openSettingsTarget: mocks.openSettingsTarget,
      openSettingsPage: mocks.openSettingsPage
    })
  }
}))

import {
  installSharedBotHostCatalog,
  sharedBotHostsAnswered
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { registerBotDeepLinkIpcBridge } from './bot-deep-link-ipc-bridge'

let uninstallCatalog: (() => void) | null = null

async function openSlackLink(sharing: boolean | null): Promise<void> {
  const pending = [{ kind: 'connector-link', source: 'slack', token: 't' }]
  const drained = new Promise<void>((resolve) => {
    vi.stubGlobal('window', {
      api: {
        sharedBotHosts: {
          list: async () => ({ hosts: [], sharing }),
          onChanged: () => () => {}
        },
        ui: {
          consumePendingBotLink: async () => {
            const link = pending.shift()
            if (!link) {
              resolve()
            }
            return link ?? null
          },
          onBotLinkPending: () => () => {}
        }
      }
    })
  })
  uninstallCatalog = installSharedBotHostCatalog()
  await sharedBotHostsAnswered()
  registerBotDeepLinkIpcBridge([])
  await drained
}

afterEach(() => {
  uninstallCatalog?.()
  uninstallCatalog = null
  vi.unstubAllGlobals()
  Object.values(mocks).forEach((mock) => mock.mockReset())
})

describe('Slack connector link eligibility', () => {
  it('only accepts a link for the current account with sharing enabled', async () => {
    mocks.redeem.mockResolvedValue({ ok: true, value: {} })
    await openSlackLink(true)
    expect(mocks.redeem).toHaveBeenCalledExactlyOnceWith('slack', 't')
    expect(mocks.openSettingsTarget).toHaveBeenCalledWith({ pane: 'orca-account', repoId: null })
  })

  it('does not complete a link refused for the wrong account', async () => {
    mocks.redeem.mockResolvedValue({ ok: false, error: 'wrong_account' })
    await openSlackLink(true)
    expect(mocks.redeem).toHaveBeenCalledExactlyOnceWith('slack', 't')
    expect(mocks.openSettingsTarget).not.toHaveBeenCalled()
    expect(mocks.openSettingsPage).not.toHaveBeenCalled()
  })

  it.each([false, null])('does not redeem a link when team sharing is %s', async (sharing) => {
    mocks.redeem.mockResolvedValue({ ok: true, value: {} })
    await openSlackLink(sharing)
    expect(mocks.redeem).not.toHaveBeenCalled()
    expect(mocks.openSettingsTarget).not.toHaveBeenCalled()
  })
})
