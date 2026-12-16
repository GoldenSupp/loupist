// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import { readBotLark, refreshBotLark } from '@/lib/bot-lark-state'
import type { Bot, BotLarkApp } from '../../../../../shared/bot-types'
import type { ConnectorLarkAppStatus } from '../../../../../shared/connector-bot-lark-contract'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import {
  BotConnectorPageShown,
  BotConnectorRowKey,
  botConnectorRowKey
} from '../bot-connector-page'
import { BotLarkCard } from './BotLarkCard'

vi.mock('@/lib/connector-setup-open', () => ({
  useConnectorSetupOpen: () => undefined
}))

vi.mock('../use-bot-host-label', () => ({
  useBotHostLabel: () => null,
  useBotComputerLabel: () => "Maya's MacBook",
  selectBotComputerLabel: () => null
}))

const APP: BotLarkApp = {
  appId: 'cli_a1b2c3d4e5f60001',
  region: 'feishu',
  botName: "Maya's agent",
  tenantName: 'Northstar Labs',
  ownerOpenId: 'ou_owner_maya',
  ownerName: 'Maya Lin'
}

const BOT: Bot = {
  id: 'bot-maya',
  name: "Maya's agent",
  hostId: LOCAL_EXECUTION_HOST_ID,
  folder: 'maya',
  folderWorkspaceId: 'ws-maya',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: false, couldNotFinish: false },
  members: [],
  slack: null,
  linear: null,
  github: null,
  larkApps: [APP],
  chatSessionId: null,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000
}

describe('Lark credential replacement', () => {
  let liveApp: ConnectorLarkAppStatus
  let stateError: string | null = null
  let replacements: unknown[]
  const originalApi = window.api

  beforeEach(() => {
    replacements = []
    stateError = null
    liveApp = {
      ...APP,
      botId: BOT.id,
      groupMsgStatus: 'active',
      wsState: 'connected'
    }
    Reflect.set(window, 'api', {
      runtime: {
        call: async ({ method, params }: { method: string; params?: unknown }) => {
          if (method === 'bots.lark.state') {
            return stateError
              ? { ok: true, result: { ok: false, error: stateError } }
              : { ok: true, result: { ok: true, value: { apps: [liveApp] } } }
          }
          if (method === 'bots.lark.connectManual') {
            replacements.push(params)
            stateError = null
            liveApp = { ...liveApp, wsState: 'connected', wsFailureReason: undefined }
            return { ok: true, result: { ok: true, value: { status: 'connected', app: liveApp } } }
          }
          if (method === 'bots.lark.cancelQr') {
            return { ok: true, result: { ok: true, value: undefined } }
          }
          return { ok: true, result: { ok: true, value: {} } }
        }
      }
    })
  })

  afterEach(() => {
    cleanup()
    Reflect.set(window, 'api', originalApi)
  })

  it.each(['auth_error', 'credentials_unreadable'])(
    'confines recovery after %s to the original app, bot and region',
    async (reason) => {
      if (reason === 'auth_error') {
        liveApp = { ...liveApp, wsState: 'failed', wsFailureReason: 'auth_error' }
      } else {
        stateError = 'credentials_unreadable'
      }
      await refreshBotLark(BOT.hostId)
      const rowKey = botConnectorRowKey(BOT, `lark:${APP.appId}`)
      render(
        <TooltipProvider>
          <ConfirmationDialogProvider>
            <BotConnectorPageShown.Provider value={rowKey}>
              <BotConnectorRowKey.Provider value={rowKey}>
                <BotLarkCard bot={BOT} app={APP} />
              </BotConnectorRowKey.Provider>
            </BotConnectorPageShown.Provider>
          </ConfirmationDialogProvider>
        </TooltipProvider>
      )
      fireEvent.click(await screen.findByRole('button', { name: 'Update credentials' }))
      const appIdInput = await screen.findByLabelText<HTMLInputElement>('App ID')
      expect(appIdInput.readOnly).toBe(true)
      fireEvent.change(appIdInput, { target: { value: 'cli_0000000000009999' } })
      expect(appIdInput.value).toBe(APP.appId)
      fireEvent.change(screen.getByLabelText('App Secret'), { target: { value: 'sec_rotated_99' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save & reconnect' }))

      await waitFor(() =>
        expect(readBotLark(BOT.hostId)).toMatchObject({
          status: 'ready',
          lark: {
            apps: [{ appId: APP.appId, botId: BOT.id, region: 'feishu', wsState: 'connected' }]
          }
        })
      )
      expect(replacements).toEqual([
        {
          botId: BOT.id,
          region: 'feishu',
          appId: APP.appId,
          appSecret: 'sec_rotated_99',
          replaceAppId: APP.appId
        }
      ])
    }
  )
})
