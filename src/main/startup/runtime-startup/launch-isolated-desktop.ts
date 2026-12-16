import { app, ipcMain } from 'electron'
import {
  NO_SHARED_HOSTS,
  setSharedHosts
} from '../../../shared/remote-runtime/pairing/shared-host-keys'
import { PR_REFRESH_BACKEND_INCARNATION } from '../../../shared/github/pull-requests/refresh/pull-request-refresh-types'
import { getCanonicalUserDataPath } from '../../persistence/loading-store/user-data-path'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { mainProcessState as state } from '../main-process-state'
import { beginChatJournalStartup, chatJournalHostServing } from './chat-journal-startup'
import type { MainProcessRuntimeLaunchOptions } from './main-process-runtime-launch'

export async function launchIsolatedDesktop(
  runtime: OrcaRuntimeService,
  options: MainProcessRuntimeLaunchOptions
): Promise<void> {
  const runtimeRpc = new OrcaRuntimeRpcServer({
    runtime,
    userDataPath: getCanonicalUserDataPath(),
    enableWebSocket: false
  })
  state.core.runtimeRpc = runtimeRpc
  setSharedHosts(NO_SHARED_HOSTS)
  // Answer renderer startup queries without starting services absent from the local desktop.
  ipcMain.handle('ownership:get', () => ({ claims: [], ownerByWorkspace: {} }))
  ipcMain.handle('ownership:consumePendingBotOpen', () => null)
  ipcMain.handle('sharedBotHosts:list', () => ({ hosts: [], sharing: false }))
  ipcMain.handle(PR_REFRESH_BACKEND_INCARNATION, () => null)
  ipcMain.handle('mobile:consumePendingUnpairedDeviceAuthFailure', () => false)
  ipcMain.handle('mobile:consumePendingPairingNotifications', () => [])
  ipcMain.handle('star-nag:onboardingCompleted', () => undefined)
  // Only the authenticated profile socket is available to the local CLI.
  beginChatJournalStartup(runtime, false)
  app.on('activate', options.handleMacAppActivation)
  await runtimeRpc.start()
  await options.openMainWindow()
  chatJournalHostServing()
}
