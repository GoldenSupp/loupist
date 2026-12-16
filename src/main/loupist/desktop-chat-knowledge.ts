import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type {
  KnowledgeRequest,
  LensWorkspaceRequest
} from '../../shared/rpc-contract/loupist-params'
import { lensHost } from './desktop-lens'
import { isRecordedStructuredWorkerSession } from '../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { requireThat } from './contract'
import { workspaceKnowledgeClient } from './desktop-knowledge-graph'
import { authorized, onKnowledgeCommit } from './world/publisher'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { RpcContext } from '../runtime/rpc/core'
import type { mainProcessState } from '../startup/main-process-state'
import {
  createChatKnowledgeStore,
  registerChatKnowledgeSettingsPort
} from './context/chat-knowledge-settings'
import { CHAT_KNOWLEDGE_DISABLED_ERROR } from './context/knowledge-access-policy'
import { clearLensInstruction } from './context/lens-instruction'
import { chatKnowledgeControl, notify } from './desktop-controls'
import type { StorageClient } from './storage/client'
import {
  desktopReader,
  workspaceAccess,
  workspaceRoomAccess,
  type Access
} from './workspace-access'

export type ChatKnowledgeRoom = {
  current: () => boolean
  close: () => void
  dispatch: (
    req: KnowledgeRequest | LensWorkspaceRequest,
    a: Access,
    ctx?: RpcContext
  ) => Promise<unknown>
}

export function bindChatKnowledge<R extends ChatKnowledgeRoom>(deps: {
  state: typeof mainProcessState
  storage: StorageClient
  current: () => boolean
  signal: () => AbortSignal
  rooms: Map<string, R>
  trusted: (event: IpcMainInvokeEvent) => boolean
  createRoom: (access: Access) => R
}) {
  const { state, storage, current, signal, rooms, trusted, createRoom } = deps
  const store = createChatKnowledgeStore(storage, {
    isSessionRetained: (sessionId) => {
      const host = getStructuredAgentSessionHost()
      return host ? host.deps.store.getConversation(sessionId) !== undefined : true
    }
  })
  const worldContentCache = new Map<string, boolean>()
  const active = new Map<AbortController, { workspace: string; session: string }>()

  const invalidateContent = (workspace?: string) => {
    if (workspace) {
      worldContentCache.delete(workspace)
    } else {
      worldContentCache.clear()
    }
  }

  const checkAccess = (event?: IpcMainInvokeEvent) =>
    !signal().aborted && current() && (!event || trusted(event))

  async function hasWorldContent(a: Access, liveSignal: AbortSignal): Promise<boolean> {
    let has = false
    const cached = worldContentCache.get(a.workspace)
    if (cached !== undefined) {
      return cached
    }
    if (workspaceKnowledgeClient()) {
      try {
        has = await desktopReader(a, liveSignal)('world', async (context) => {
          const { revisions } = await authorized(
            context,
            { scope: context.scope, purpose: 'editor', passive: true },
            context.signal
          )
          return revisions.some((row) => row.available && row.current)
        })
      } catch {
        has = false
      }
    }
    worldContentCache.set(a.workspace, has)
    return has
  }

  const unregisterPort = registerChatKnowledgeSettingsPort({
    isEnabled: (workspaceId, sessionId) =>
      store.isEnabled(workspaceId, sessionId, () => checkAccess()),
    readRules: async (workspaceId, sessionId) => {
      const liveSignal = signal()
      const a = await workspaceRoomAccess(state, `id:${workspaceId}`, () => checkAccess())
      const { readLensRules } = await import('./lens-wiki/service')
      const allowed = () => {
        const runtime = state.core.runtime
        const db = runtime?.getOrchestrationDb()
        const row = getStructuredAgentSessionHost()?.deps.store.getConversation(sessionId)
        return Boolean(
          runtime &&
          db &&
          a.current() &&
          !liveSignal.aborted &&
          isOrcaSessionId(sessionId) &&
          row?.location.workspaceId === workspaceId &&
          row.location.executionHostId === LOCAL_EXECUTION_HOST_ID &&
          runtime.chatTabPersonOf(sessionId) === 'owner' &&
          !runtime.teammateChatTabSessionIds().has(sessionId) &&
          !isRecordedStructuredWorkerSession(sessionId, db) &&
          store.isEnabledCached(workspaceId, sessionId)
        )
      }
      if (!allowed()) {
        return
      }
      const rules = await readLensRules(lensHost(a, liveSignal, 'agent', allowed))
      return allowed() ? rules : undefined
    },
    hasKnowledgeContent: async (workspaceId) => {
      try {
        const liveSignal = signal()
        const a = await workspaceRoomAccess(state, `id:${workspaceId}`, () => checkAccess())
        try {
          const { hasLensContent } = await import('./lens-wiki/service')
          if (a.current() && (await hasLensContent(lensHost(a, liveSignal, 'agent')))) {
            return true
          }
        } catch {
          // An unreadable wiki must not hide available World records.
        }
        return await hasWorldContent(a, liveSignal)
      } catch {
        return false
      }
    }
  })

  const uncommit = onKnowledgeCommit(() => {
    invalidateContent()
  })

  ipcMain.handle('loupist:chatKnowledge', async (event, input) => {
    const request = chatKnowledgeControl.parse(input)
    const a = await workspaceAccess(state, request.selector, () => checkAccess(event))
    let result
    if (request.action === 'get') {
      result = await store.getState(a.workspace, request.sessionId, a.current)
    } else if (request.action === 'setWorkspaceDefault') {
      result = await store.setWorkspaceDefault(
        a.workspace,
        request.enabled,
        request.sessionId,
        a.current
      )
    } else {
      const host = getStructuredAgentSessionHost()
      const rec = host?.deps.store.getConversation(request.sessionId)
      requireThat(!rec || rec.location.workspaceId === a.workspace, 'denied')
      result = await store.setSessionOverride(
        a.workspace,
        request.sessionId,
        request.enabled,
        a.current
      )
    }
    if (request.action !== 'get') {
      clearLensInstruction(request.action === 'setSessionOverride' ? request.sessionId : undefined)
      for (const [stop, { workspace, session }] of active) {
        if (workspace === a.workspace && !store.isEnabledCached(workspace, session)) {
          stop.abort()
        }
      }
      notify({ workspace: a.workspace, domain: 'knowledge', chatKnowledge: true })
    }
    return result
  })

  async function dispatchRpc(
    req: KnowledgeRequest | LensWorkspaceRequest,
    ctx: RpcContext
  ): Promise<unknown> {
    const a = await workspaceAccess(state, req.selector, () => checkAccess(), ctx)
    let target = rooms.get(a.scope)
    if (target && !target.current()) {
      target.close()
      rooms.delete(a.scope)
      target = undefined
    }
    if (a.session) {
      requireThat(a.sessionAuthenticated(), 'denied')
      requireThat(
        await store.isEnabled(a.workspace, a.session, a.current),
        CHAT_KNOWLEDGE_DISABLED_ERROR
      )
    }
    if (!target) {
      const roomAccess = await workspaceRoomAccess(state, req.selector, () => checkAccess())
      requireThat(roomAccess.scope === a.scope, 'denied')
      target = rooms.get(roomAccess.scope)
      if (target && !target.current()) {
        target.close()
        rooms.delete(roomAccess.scope)
        target = undefined
      }
      if (!target) {
        target = createRoom(roomAccess)
        rooms.set(roomAccess.scope, target)
      }
    }
    if (!a.session) {
      return target.dispatch(req, a, ctx)
    }
    requireThat(store.isEnabledCached(a.workspace, a.session), CHAT_KNOWLEDGE_DISABLED_ERROR)
    const stop = new AbortController()
    active.set(stop, { workspace: a.workspace, session: a.session })
    try {
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, stop.signal]) : stop.signal
      return await target.dispatch(req, a, { ...ctx, signal })
    } finally {
      active.delete(stop)
    }
  }

  return {
    isEnabledCached: (workspaceId: string, sessionId?: string) =>
      store.isEnabledCached(workspaceId, sessionId),
    dispatchRpc,
    invalidateContent,
    dispose: () => {
      clearLensInstruction()
      uncommit()
      unregisterPort()
      for (const stop of active.keys()) {
        stop.abort()
      }
      active.clear()
      worldContentCache.clear()
      store.invalidate()
      ipcMain.removeHandler('loupist:chatKnowledge')
    }
  }
}
