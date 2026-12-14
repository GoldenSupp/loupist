import { desktopPrograms } from './desktop-programs'
import { randomUUID } from 'node:crypto'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import {
  control,
  focused,
  sourceActions,
  notify,
  confirmSharing,
  needsFocus,
  type ControlInput
} from './desktop-controls'
import {
  PortfolioParams,
  KnowledgeParams,
  type KnowledgeRequest,
  type PortfolioRequest
} from '../../shared/rpc-contract/loupist-params'
import type { Domain, Access as GrantStatus } from '../../shared/loupist/bridge'
import { ownDesktopAssets } from './lifetime'
import { registerDesktopAssets } from '../aie/desktop-assets'
import { key, requireThat } from '../aie/contract'
import { workspaceKnowledgeClient } from '../aie/desktop-knowledge-graph'
import type { mainProcessState } from '../startup/main-process-state'
import type { RpcContext } from '../runtime/rpc/core'
import { sessionMcpServerList } from '../runtime/rpc/methods/mcp-server-list'
import { profileStorage, retireStorage } from './storage/client'
import { registerWorkspaceService } from './rpc'
import { workspaceAccess, desktopReader, type Access } from './workspace-access'
import { builtin } from './knowledge/builtin'
import { knowledgeHub } from './knowledge/hub'
import { portfolio } from './portfolio/books'
import { desktopFeed } from './desktop-feed'
import { desktopLens, bindLens } from './desktop-lens'

export async function registerLoupist(state: typeof mainProcessState) {
  const { registerDesktopKnowledge } = await import('../aie/desktop-knowledge')
  await registerDesktopKnowledge(state)
  const assets = registerDesktopAssets(state)
  if (!assets) {
    return
  }
  const retire = bind(state, assets.current, assets.trusted)
  ownDesktopAssets(() => assets.close().then(retire))
}
function bind(
  state: typeof mainProcessState,
  current: () => boolean,
  trusted: (event: IpcMainInvokeEvent) => boolean
) {
  const account = state.core.orcaAccount
  const directory = state.activeOrcaProfile?.profileDirectory
  requireThat(account && directory, 'denied')
  const storage = profileStorage(directory)
  let lifetime = new AbortController()
  const programs = desktopPrograms(state, storage, current, trusted)
  const rooms = new Map<string, ReturnType<typeof room>>()
  function room(access: Access) {
    const { scope, workspace, project } = access
    const signal = lifetime.signal
    const grants = new Map<Domain, AbortController>()
    const editor = desktopReader(access, signal)
    let reader: ReturnType<typeof desktopReader> | undefined
    let setup: string | undefined
    const changed = (domain: Domain, revoked = false) => notify({ workspace, domain, revoked })
    const desk = desktopLens(storage, access, signal, editor)
    const publish = () => changed('knowledge')
    const hub = knowledgeHub(storage, scope, workspace, publish, key('chart', project, workspace))
    const active = () => access.current() && !signal.aborted
    const research = builtin(storage, scope, active, signal, publish)
    const bookChange = (receipt: { cursor: number; requestId: string }) => {
      for (const target of rooms.values()) {
        if (target.project === project) {
          notify({
            domain: 'portfolio',
            workspace: target.workspace,
            cursor: receipt.cursor,
            requestId: receipt.requestId
          })
        }
      }
    }
    const sync = desktopFeed(access, signal, storage, bookChange, changed, focused)
    function revoke(domain: Domain) {
      grants.get(domain)?.abort()
      grants.delete(domain)
      if (domain === 'knowledge') {
        desk.revoke()
        hub.clear()
        reader = undefined
      }
      changed(domain, true)
    }
    async function knowledge(
      req: KnowledgeRequest,
      live: () => boolean,
      lifetime: AbortSignal,
      desktop: boolean
    ) {
      return hub.run(req, live, lifetime, {
        native: !!workspaceKnowledgeClient(),
        ...sourceActions(editor, desktop, live),
        list: async () => (await sessionMcpServerList()).servers,
        setup: async () => {
          requireThat(req.action === 'connect', 'invalid_request')
          setup = req.preset
          changed('knowledge')
          return { status: 'approval_required', preset: setup }
        },
        builtin: async (request) => {
          const owner = desktop ? editor : reader
          requireThat(owner, 'approval_required')
          return research.run(owner, request, undefined, desktop)
        }
      })
    }
    async function dispatch(req: PortfolioRequest | KnowledgeRequest, a: Access, ctx?: RpcContext) {
      const domain = PortfolioParams.safeParse(req).success ? 'portfolio' : 'knowledge'
      const grant = grants.get(domain)
      requireThat(!ctx || grant, 'approval_required')
      const live = AbortSignal.any([
        signal,
        ...(ctx?.signal ? [ctx.signal] : []),
        ...(ctx && grant ? [grant.signal] : [])
      ])
      const valid = () => !live.aborted && a.current() && access.current()
      requireThat(valid(), 'denied')
      if (!ctx && needsFocus(req)) {
        focused()
      }
      const result =
        domain === 'portfolio'
          ? await portfolio(
              storage,
              project,
              PortfolioParams.parse(req),
              {
                current: valid,
                workspace: scope,
                signal: live,
                review: !ctx && req.action === 'apply'
              },
              bookChange
            )
          : await knowledge(KnowledgeParams.parse(req), valid, live, !ctx)
      requireThat(valid(), 'denied')
      return result
    }
    async function manage(input: ControlInput): Promise<GrantStatus> {
      const { domain, action, id } = input
      if (action !== 'access') {
        focused()
      }
      if (action === 'allow') {
        if (await confirmSharing(domain, workspace)) {
          requireThat(access.current() && !signal.aborted, 'denied')
          revoke(domain)
          const grant = new AbortController()
          grants.set(domain, grant)
          if (domain === 'knowledge') {
            reader = desktopReader(access, AbortSignal.any([signal, grant.signal]))
          }
          changed(domain)
        }
      }
      if (action === 'deny') {
        revoke(domain)
      }
      if (action === 'start' && domain === 'portfolio') {
        await sync.start()
      }
      if (action === 'stop') {
        sync.stop()
      }
      if (action === 'accept' || action === 'reject') {
        if (id === 'setup') {
          if (action === 'accept' && setup && (setup === 'obsidian' || setup === 'markdown')) {
            await knowledge(
              {
                selector: input.selector,
                action: 'connect',
                preset: setup,
                requestId: randomUUID()
              },
              access.current,
              signal,
              true
            )
          }
          setup = undefined
          changed('knowledge')
        } else {
          requireThat(id && domain === 'knowledge', 'approval_required')
          const draft = (await research.pending()).find((d) => d.id === id)
          requireThat(draft, 'unknown_proposal')
          await research.run(
            editor,
            {
              action: draft.view,
              selector: input.selector,
              requestId: randomUUID(),
              verb: action === 'accept' ? 'apply' : 'discard',
              ref: id
            },
            focused()
          )
        }
      }
      return {
        allowed: grants.has(domain),
        running: sync.running,
        error: domain === 'portfolio' ? sync.error : undefined,
        pending:
          domain === 'knowledge'
            ? [
                ...(setup ? [{ id: 'setup', summary: `Connect ${setup}` }] : []),
                ...(await research.pending())
              ]
            : []
      }
    }
    return {
      workspace,
      project,
      manage,
      desk,
      dispatch,
      current: access.current,
      close() {
        sync.stop()
        revoke('knowledge')
        revoke('portfolio')
      }
    }
  }
  async function resolve(selector: string, event?: IpcMainInvokeEvent, ctx?: RpcContext) {
    const active = lifetime
    const a = await workspaceAccess(
      state,
      selector,
      () => active === lifetime && current() && (!event || trusted(event)),
      ctx
    )
    let target = rooms.get(a.scope)
    if (target && !target.current()) {
      target.close()
      rooms.delete(a.scope)
      target = undefined
    }
    if (!target) {
      requireThat(event, 'approval_required')
      rooms.set(a.scope, (target = room(a)))
    }
    return { a, target }
  }
  const remove = registerWorkspaceService(async (req, ctx) => {
    if ('program' in req) {
      return programs.request(req, ctx)
    }
    const { a, target } = await resolve(req.selector, undefined, ctx)
    return target.dispatch(req, a, ctx)
  })
  const unbindLens = bindLens(state.core.automations, rooms, resolve)
  ipcMain.handle('loupist:control', async (event, input) => {
    const request = control.parse(input)
    const { target, a } = await resolve(request.selector, event)
    const status = await target.manage(request)
    requireThat(a.current(), 'denied')
    return status
  })
  for (const domain of ['portfolio', 'knowledge'] as const) {
    ipcMain.handle(`loupist:${domain}`, async (event, input) => {
      const req = (domain === 'portfolio' ? PortfolioParams : KnowledgeParams).parse(input)
      const { a, target } = await resolve(req.selector, event)
      return target.dispatch(req, a)
    })
  }
  function reset() {
    lifetime.abort()
    programs.reset()
    rooms.forEach((target) => target.close())
    rooms.clear()
    lifetime = new AbortController()
  }
  const signOut = account.onSignOutStarted(reset)
  return async () => {
    unbindLens()
    signOut()
    reset()
    remove()
    ;['control', 'portfolio', 'knowledge'].forEach((k) => ipcMain.removeHandler(`loupist:${k}`))
    try {
      await programs.retire()
    } finally {
      await retireStorage(directory)
    }
  }
}
