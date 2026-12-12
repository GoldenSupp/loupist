import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { dialog, ipcMain, type WebFrameMain } from 'electron'
import { notesCommand, type NotesDelivery, type NotesResult } from '../../shared/loupist-obsidian'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrcaAccountService } from '../orca-profiles/orca-account-service'
import { desktopProfile } from '../loupist/obsidian/desktop-profile'
import {
  isDeviceManaged,
  isManagedPolicyInitialized
} from '../orca-profiles/managed-policy/managed-policy-state'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { onTeamCapabilitiesInvalidated } from '../orca-profiles/cloud-auth/active-team-capabilities'
import { onOrcaCloudSessionInvalidated } from '../orca-profiles/cloud-session/profile-cloud-session-invalidation'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { sessionHostMcpDelivered } from '../mcp-servers/session-host-mcp-delivery'
import { desktopLaunchFor } from '../loupist/obsidian/desktop-launch'
import type { openLocalNotes } from '../loupist/obsidian/desktop-issuer'
import { chatPersonOf } from '../bots/team-share/chat-tab-person'
import { isBotsProjectGroup } from '../bots/bot-home'
import { getTrustedUIRendererWindow, isTrustedUIRendererMainFrame } from './ui'
import { abortWhenRendererGone } from './renderer-requests/renderer-lifetime-abort'

const receiptId = lazyZodSchema(() => z.uuid())
const transport = lazyZodSchema(() =>
  z.union([
    notesCommand,
    z.strictObject({
      action: z.literal('verifyDelivery'),
      attempt: receiptId,
      grant: receiptId,
      deliveryId: receiptId
    })
  ])
)

type Active = {
  pending?: { requestId: string; deliveryId: string }
  attempt: string
  frame: WebFrameMain
  close: () => void
  reader?: Awaited<ReturnType<typeof openLocalNotes>>
}

function issue(entry: Active, requestId: string, result: NotesResult): NotesDelivery {
  const receipt = { requestId, deliveryId: randomUUID() }
  entry.pending = receipt
  return { ...result, ...receipt }
}

export function registerDesktopObsidian(
  store: Store,
  runtime: OrcaRuntimeService,
  account: OrcaAccountService,
  readProjectOwner?: (
    runtime: OrcaRuntimeService,
    target: { sessionId: string; workspace: string; projectId: string }
  ) => string | null
) {
  let active: Active | undefined
  ipcMain.handle('obsidian:local', async ({ sender, senderFrame }, raw: unknown) => {
    const window = getTrustedUIRendererWindow()
    const valid = () =>
      !!window &&
      !window.isDestroyed() &&
      window === getTrustedUIRendererWindow() &&
      window.webContents === sender &&
      isTrustedUIRendererMainFrame({ sender, senderFrame }) &&
      runtime.isAuthoritativeWindowLive(window.id)
    if (!raw || typeof raw !== 'object' || !('requestId' in raw)) {
      return null
    }
    const { requestId, ...payload } = raw
    const parsed = transport.safeParse(payload)
    if (
      typeof requestId !== 'string' ||
      !receiptId.safeParse(requestId).success ||
      !parsed.success ||
      !window ||
      !senderFrame ||
      !valid()
    ) {
      return null
    }
    const command = parsed.data
    const { attempt } = command
    if (command.action !== 'open') {
      const prior = active
      if (!prior || prior.frame !== senderFrame || prior.attempt !== attempt) {
        return null
      }
      if (command.action === 'close') {
        prior.close()
        return null
      }
      const reader = prior.reader
      if (!reader || command.grant !== reader.ready.grant) {
        return null
      }
      if (command.action === 'verifyDelivery') {
        const receipt = prior.pending
        if (receipt?.requestId !== requestId || receipt.deliveryId !== command.deliveryId) {
          return null
        }
        if (!(await reader.fresh()) || prior.pending !== receipt) {
          return null
        }
        delete prior.pending
        return reader.current() && active === prior && valid() ? receipt.deliveryId : null
      }
      delete prior.pending
      const value = await reader.request(command)
      return value && (await reader.fresh()) && active === prior && valid() && reader.current()
        ? issue(prior, requestId, value)
        : null
    }
    active?.close()
    const { sessionId } = command
    const host = getStructuredAgentSessionHost()
    const launch = desktopLaunchFor(sessionHostMcpDelivered(sessionId))
    if (
      !readProjectOwner ||
      !host ||
      !launch ||
      launch.record.sessionId !== sessionId ||
      launch.record.provider !== command.agent ||
      launch.record.location.workspaceId !== command.workspaceId ||
      launch.context.store !== host.deps.store ||
      host.deps.launchTools !== launch.context.deps.launchTools ||
      !window.isFocused()
    ) {
      return null
    }
    const gone = abortWhenRendererGone(sender)
    const controller = new AbortController()
    const signal = AbortSignal.any([gone.signal, controller.signal, launch.ended])
    const close = () => controller.abort()
    const entry: Active = { attempt, frame: senderFrame, close }
    active = entry
    const cleanup = [gone.dispose]
    function dispose() {
      if (active === entry) {
        active = undefined
      }
      entry.reader?.close()
      for (const stop of cleanup.splice(0)) {
        stop()
      }
      try {
        if (valid()) {
          senderFrame?.send('obsidian:ended', attempt)
        }
      } catch {
        // The document can disappear during teardown.
      }
    }
    signal.addEventListener('abort', dispose, { once: true })
    function liveTab() {
      if (
        signal.aborted ||
        active !== entry ||
        !valid() ||
        !host ||
        !launch ||
        host !== getStructuredAgentSessionHost() ||
        !host.hasSession(sessionId) ||
        !host.isSessionTabVisible(sessionId) ||
        host.deps.store.deletedChats.hasSession(sessionId) ||
        host.deps.toolFreeSession?.(sessionId) !== false ||
        host.deps.teammateListsChat?.(sessionId, launch.record.location.workspaceId) !== false ||
        runtime.chatTabPersonOf(sessionId) !== 'owner' ||
        runtime.teammateChatTabSessionIds().has(sessionId) ||
        host.sessionAgent(sessionId) !== launch.record.provider
      ) {
        return null
      }
      const conversation = host.deps.store.getConversation(sessionId)
      if (
        conversation?.sessionId !== sessionId ||
        conversation.location.workspaceId !== launch.record.location.workspaceId ||
        conversation.provider !== launch.record.provider ||
        conversation.conversationCommand?.command === 'clear'
      ) {
        return null
      }
      const tabId = host.getSessionTabId(sessionId)
      if (!tabId || !isManagedPolicyInitialized() || isDeviceManaged()) {
        return null
      }
      return { tabId, stateDirectory: getProfileUserDataPath() }
    }
    try {
      const crew = runtime.getCrewReadModelHost()
      const database = runtime.getExistingOrchestrationDbForReceipts()
      if (!database) {
        close()
        return null
      }
      const initial = liveTab()
      if (!initial) {
        close()
        return null
      }
      cleanup.push(onStructuredAgentSessionHostChanged(close))
      cleanup.push(onTeamCapabilitiesInvalidated(close))
      cleanup.push(onOrcaCloudSessionInvalidated(close))
      cleanup.push(account.onSignOutStarted(close))
      cleanup.push(store.onSettingsChanged(close))
      const currentTab = () => {
        const tab = liveTab()
        return tab?.tabId === initial.tabId && tab.stateDirectory === initial.stateDirectory
      }
      const profile = await desktopProfile(initial, currentTab)
      if (!profile || !currentTab()) {
        close()
        return null
      }
      const { openLocalNotes } = await import('../loupist/obsidian/desktop-issuer')
      if (!currentTab()) {
        close()
        return null
      }
      const reader = await openLocalNotes(
        launch,
        {
          store,
          ...profile,
          projectOwner(projectId) {
            if (
              runtime.getExistingOrchestrationDbForReceipts() !== database ||
              crew.getOrchestrationDb() !== database ||
              runtime.getOrchestrationDb() !== database
            ) {
              return null
            }
            const { starter, tab } = chatPersonOf(runtime, store.getBots(), sessionId)
            if (starter !== 'owner' || tab !== 'owner') {
              return null
            }
            return readProjectOwner(runtime, {
              sessionId,
              workspace: command.workspaceId,
              projectId
            })
          },
          botsGroup: isBotsProjectGroup,
          watch(check) {
            cleanup.push(crew.orchestrationDbChanges.subscribe(check))
            const stop = store.onStateWritten(check)
            cleanup.push(stop)
            // A /clear predecessor can change the canonical owner without touching this tab.
            cleanup.push(host.deps.store.onRecordsChanged(check))
            return close
          },
          async approve(details, cancel) {
            if (!valid() || !window.isFocused() || cancel.aborted) {
              return false
            }
            const answer = await dialog.showMessageBox(window, {
              type: 'question',
              buttons: ['Cancel', 'Read this folder'],
              cancelId: 0,
              defaultId: 0,
              signal: cancel,
              message: 'Use this workspace as the local Markdown source?',
              detail: `${details}\n\nAllow this chat’s desktop reader to search and display Markdown files directly in this folder until the tray closes. No edits or provider sharing.`
            })
            return answer.response === 1 && !cancel.aborted && valid()
          }
        },
        signal
      )
      if (!reader || !(await reader.fresh()) || active !== entry || !reader.current()) {
        close()
        return null
      }
      entry.reader = reader
      reader.signal.addEventListener('abort', close, { once: true })
      return issue(entry, requestId, reader.ready)
    } catch {
      close()
      return null
    }
  })
}
