// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import * as rpc from '@/runtime/rpc/calls/runtime-rpc-call'
import { createGlobalSettingsFixture } from '../../../../../shared/settings/global-settings-test-fixture'
import {
  LOCAL_SETTINGS_HOST_SCOPE,
  type SettingsHostScope
} from '../host-scope/settings-host-scope'
import { ClaudeSubagentNavigationSetting } from './AgentsPane'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('clears the previous host’s policy and ignores a late refusal after switching hosts', async () => {
  const slow = Promise.withResolvers<{ blocked: boolean }>()
  const policy = vi
    .spyOn(rpc, 'callRuntimeRpc')
    .mockResolvedValue({ blocked: true })
    .mockResolvedValueOnce({ blocked: true })
    .mockReturnValueOnce(slow.promise)
  const settings = createGlobalSettingsFixture({ claudeSubagentNavigationEnabled: true })
  const setting = (hostScope: SettingsHostScope) => (
    <TooltipProvider>
      <ClaudeSubagentNavigationSetting
        settings={settings}
        updateSettings={vi.fn()}
        hostScope={hostScope}
      />
    </TooltipProvider>
  )

  const { rerender } = render(setting(LOCAL_SETTINGS_HOST_SCOPE))
  await screen.findByRole('note')

  const target = { kind: 'environment', environmentId: 'env-remote' } as const
  rerender(setting({ target, available: true }))
  expect(screen.queryByRole('note')).toBeNull()
  expect(policy).toHaveBeenLastCalledWith(target, 'agentHooks.getClaudeSideloadPolicy', null)

  rerender(setting({ target, available: false }))
  await act(async () => slow.resolve({ blocked: true }))
  expect(screen.queryByRole('note')).toBeNull()
})
