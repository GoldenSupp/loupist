import { randomUUID } from 'node:crypto'
import { publishChart } from '../aie/desktop-charts'
import { chartScope } from '../aie/investment-storage'
import { requireThat } from '../aie/contract'
import { initializeWorld } from '../aie/world/publisher'
import { worldStorageState } from './knowledge/builtin-processing'
import type { RpcContext } from '../runtime/rpc/core'
import { sessionMcpServerList } from '../runtime/rpc/methods/mcp-server-list'
import {
  KnowledgeParams,
  PortfolioParams,
  type KnowledgeRequest,
  type PortfolioRequest
} from '../../shared/rpc-contract/loupist-params'
import type { Access as GrantStatus, Domain } from '../../shared/loupist/bridge'
import {
  confirmTransition,
  confirmSharing,
  focused,
  needsFocus,
  notify,
  sourceActions,
  type ControlInput
} from './desktop-controls'
import { desktopFeed } from './desktop-feed'
import { desktopLens } from './desktop-lens'
import { builtin } from './knowledge/builtin'
import { knowledgeHub } from './knowledge/hub'
import { portfolio } from './portfolio/books'
import type { StorageClient } from './storage/client'
import { desktopReader, type Access } from './workspace-access'

export function createWorkspaceRoom(
  access: Access,
  deps: {
    storage: StorageClient
    signal: AbortSignal
    rooms: () => Iterable<{ workspace: string; project: string }>
    onKnowledgeChanged: (workspace: string) => void
    isChatKnowledgeEnabled: (workspace: string, sessionId: string) => boolean | undefined
  }
) {
  const { scope, workspace, project } = access
  const { storage, signal } = deps
  const grants = new Map<Domain, AbortController>()
  const editor = desktopReader(access, signal)
  let reader: ReturnType<typeof desktopReader> | undefined
  let setup: string | undefined
  const changed = (domain: Domain, revoked = false) => {
    if (domain === 'knowledge') {
      deps.onKnowledgeChanged(workspace)
    }
    notify({ workspace, domain, revoked })
  }
  const desk = desktopLens(storage, access, signal, editor)
  const publish = () => changed('knowledge')
  const hub = knowledgeHub(
    storage,
    scope,
    workspace,
    publish,
    chartScope(project, workspace, access.instance, access.cwd),
    publishChart
  )
  const active = () => access.current() && !signal.aborted
  const research = builtin(storage, scope, active, signal, publish)
  const bookChange = (receipt: { cursor: number; requestId: string }) => {
    for (const target of deps.rooms()) {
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
    desktop: boolean,
    sessionReader?: ReturnType<typeof desktopReader>
  ) {
    return hub.run(req, live, lifetime, {
      world: () => worldStorageState(desktop ? editor : (reader ?? sessionReader)),
      ...sourceActions(editor, desktop, live),
      list: async () => (await sessionMcpServerList()).servers,
      setup: async () => {
        requireThat(req.action === 'connect', 'invalid_request')
        setup = req.preset
        changed('knowledge')
        return { status: 'approval_required', preset: setup }
      },
      builtin: async (request) => {
        const owner = desktop ? editor : (reader ?? sessionReader)
        requireThat(owner, 'approval_required')
        const guarded = desktopReader({ ...access, current: live }, lifetime)
        return builtin(storage, scope, live, lifetime, publish).run(
          guarded,
          request,
          undefined,
          desktop
        )
      }
    })
  }

  async function dispatch(
    req: PortfolioRequest | KnowledgeRequest,
    a: Access,
    ctx?: RpcContext,
    sessionReadOnly = false
  ) {
    const domain = PortfolioParams.safeParse(req).success ? 'portfolio' : 'knowledge'
    const grant = grants.get(domain)
    requireThat(!ctx || grant || (domain === 'knowledge' && sessionReadOnly), 'approval_required')
    const live = AbortSignal.any([
      signal,
      ...(ctx?.signal ? [ctx.signal] : []),
      ...(ctx && grant ? [grant.signal] : [])
    ])
    const valid = () =>
      !live.aborted &&
      a.current() &&
      access.current() &&
      (!ctx ||
        !a.session ||
        (a.sessionAuthenticated() &&
          (domain !== 'knowledge' ||
            deps.isChatKnowledgeEnabled(a.workspace, a.session) !== false)))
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
        : await knowledge(
            KnowledgeParams.parse(req),
            valid,
            live,
            !ctx,
            ctx && sessionReadOnly ? desktopReader({ ...a, current: valid }, live) : undefined
          )
    requireThat(valid(), 'denied')
    return result
  }

  async function manage(input: ControlInput): Promise<GrantStatus> {
    const { domain, action, id } = input
    if (action !== 'access') {
      focused()
    }
    if (action === 'initializeWorld') {
      requireThat(domain === 'knowledge', 'denied')
      await editor('world', (context) =>
        initializeWorld(context, focused, (detail) => confirmTransition(access.projectName, detail))
      )
      changed('knowledge')
    }
    if (action === 'allow') {
      if (await confirmSharing(domain, workspace, access.projectName)) {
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
              ...(setup
                ? [
                    {
                      id: 'setup',
                      preset: setup,
                      summary: ['markdown', 'obsidian'].includes(setup)
                        ? `Connect ${setup}`
                        : `Open settings for ${setup}`
                    }
                  ]
                : []),
              ...(await research.pending(editor))
            ]
          : []
    }
  }

  return {
    workspace,
    worldOwner: JSON.stringify(['project', access.projectId]),
    project,
    manage,
    desk,
    dispatch,
    hasGrant: (domain: Domain) => grants.has(domain),
    current: access.current,
    close() {
      sync.stop()
      revoke('knowledge')
      revoke('portfolio')
    }
  }
}
