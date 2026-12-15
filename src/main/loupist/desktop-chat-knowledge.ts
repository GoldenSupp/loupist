import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { KnowledgeRequest } from '../../shared/rpc-contract/loupist-params'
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
  dispatch: (req: KnowledgeRequest, a: Access, ctx?: RpcContext) => Promise<unknown>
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
  const worldSourcesCache = new Map<string, boolean>()
  const active = new Map<AbortController, { workspace: string; session: string }>()

  const invalidateSources = (workspace?: string) => {
    if (workspace) {
      worldSourcesCache.delete(workspace)
    } else {
      worldSourcesCache.clear()
    }
  }

  const checkAccess = (event?: IpcMainInvokeEvent) =>
    !signal().aborted && current() && (!event || trusted(event))

  async function hasKnowledgeSources(a: Access, liveSignal: AbortSignal): Promise<boolean> {
    let has = false
    try {
      const { body } = await storage.read(
        { family: 'sources', scope: a.scope },
        () => !liveSignal.aborted && a.current()
      )
      if (body) {
        const parsed: unknown = JSON.parse(body.toString())
        const mounts = Array.isArray(parsed)
          ? parsed
          : parsed &&
              typeof parsed === 'object' &&
              'mounts' in parsed &&
              Array.isArray(parsed.mounts)
            ? parsed.mounts
            : []
        if (mounts.length > 0) {
          const denials = await storage.read(
            { family: 'source_revocations', scope: a.scope },
            () => !liveSignal.aborted && a.current()
          )
          const revoked = new Set<string>(denials.body ? JSON.parse(denials.body.toString()) : [])
          has = mounts.some((mount) => typeof mount?.id === 'string' && !revoked.has(mount.id))
        }
      }
    } catch {
      /* ignore missing/unreadable sources */
    }
    if (has) {
      return true
    }
    const cached = worldSourcesCache.get(a.workspace)
    if (cached !== undefined) {
      return cached
    }
    if (workspaceKnowledgeClient()) {
      try {
        has = await desktopReader(a, liveSignal)('world', async (context) => {
          const { revisions } = await authorized(
            context,
            { scope: context.scope, purpose: 'editor' },
            context.signal
          )
          return revisions.some((row) => row.available && row.current)
        })
      } catch {
        has = false
      }
    }
    worldSourcesCache.set(a.workspace, has)
    return has
  }

  const unregisterPort = registerChatKnowledgeSettingsPort({
    isEnabled: (workspaceId, sessionId) =>
      store.isEnabled(workspaceId, sessionId, () => checkAccess()),
    hasKnowledgeContent: async (workspaceId) => {
      try {
        const liveSignal = signal()
        const a = await workspaceRoomAccess(state, `id:${workspaceId}`, () => checkAccess())
        return await hasKnowledgeSources(a, liveSignal)
      } catch {
        return false
      }
    }
  })

  const uncommit = onKnowledgeCommit(() => {
    invalidateSources()
  })

  ipcMain.handle('loupist:chatKnowledge', async (event, input) => {
    const request = chatKnowledgeControl.parse(input)
    const liveSignal = signal()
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
      for (const [stop, { workspace, session }] of active) {
        if (workspace === a.workspace && !store.isEnabledCached(workspace, session)) {
          stop.abort()
        }
      }
      notify({ workspace: a.workspace, domain: 'knowledge', chatKnowledge: true })
    }
    return {
      ...result,
      hasSources:
        (!request.sessionId || result.effective) && (await hasKnowledgeSources(a, liveSignal))
    }
  })

  async function dispatchRpc(req: KnowledgeRequest, ctx: RpcContext): Promise<unknown> {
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
    invalidateSources,
    dispose: () => {
      uncommit()
      unregisterPort()
      for (const stop of active.keys()) {
        stop.abort()
      }
      active.clear()
      worldSourcesCache.clear()
      store.invalidate()
      ipcMain.removeHandler('loupist:chatKnowledge')
    }
  }
}
