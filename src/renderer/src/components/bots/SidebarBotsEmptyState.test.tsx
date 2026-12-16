// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { selectBotsEnabled } from '@/lib/bots-enabled'
import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { BotsSettingsPane } from '../settings/bots/BotsSettingsPane'
import { LOCAL_SETTINGS_HOST_SCOPE } from '../settings/host-scope/settings-host-scope'
import { SidebarBotsSection } from './SidebarBotsSection'
import { resetSidebarBotsCardPitchForTest } from './sidebar-bots-card-pitch'

vi.mock('../settings/bots/bot-settings-computers', () => ({
  useBotSettingsComputers: () => [],
  useBotSettingsAccounts: () => []
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: async () => ({ bots: [], groups: [], threadReplies: true })
}))

let settings: GlobalSettings
const decline = async (): Promise<boolean> => false

beforeEach(() => {
  settings = getDefaultSettings('/fixture')
  useAppStore.setState({
    settings,
    persistedUIReady: true,
    markFeatureTipsSeen: (ids) =>
      useAppStore.setState((s) => ({
        featureTipsSeenIds: [...new Set([...s.featureTipsSeenIds, ...ids])]
      })),
    updateSettings: async (updates) => {
      settings = { ...settings, ...updates }
      useAppStore.setState({ settings })
    }
  })
})

afterEach(() => {
  cleanup()
  resetSidebarBotsCardPitchForTest()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function botsShown(): boolean {
  return selectBotsEnabled(useAppStore.getState())
}

function renderEnableBots(): HTMLElement {
  render(
    <TooltipProvider>
      <BotsSettingsPane
        settings={settings}
        updateSettings={(updates) => void useAppStore.getState().updateSettings(updates)}
        updateCleanupSettings={() => {}}
        cleanupHostScope={LOCAL_SETTINGS_HOST_SCOPE}
      />
    </TooltipProvider>
  )
  return screen.getByRole('switch', { name: 'Enable bots' })
}

it('renders no default first-bot promo banner when no bots exist', () => {
  render(
    <ConfirmationDialogContext.Provider value={decline}>
      <TooltipProvider>
        <SidebarBotsSection onOpenBot={() => {}} />
      </TooltipProvider>
    </ConfirmationDialogContext.Provider>
  )
  expect(screen.queryByText('Your AI teammate')).toBeNull()
})

it('turning Enable bots off still hides the Bots section', async () => {
  const enable = renderEnableBots()
  expect(enable.getAttribute('aria-checked')).toBe('true')
  await act(async () => {
    fireEvent.click(enable)
  })
  expect(settings.botsEnabled).toBe(false)
  expect(botsShown()).toBe(false)
})
