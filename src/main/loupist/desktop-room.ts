import { randomUUID } from 'node:crypto'
import { publishChart } from './desktop-charts'
import { chartScope } from './investment-storage'
import { requireThat } from './contract'
import { initializeWorld } from './world/publisher'
import { worldStorageState } from './knowledge/builtin-processing'
import type { RpcContext } from '../runtime/rpc/core'
import { sessionMcpServerList } from '../runtime/rpc/methods/mcp-server-list'
import {
  KnowledgeParams,
  PortfolioParams,
  type KnowledgeRequest,
  type PortfolioRequest
} from '../../shared/rpc-contract/loupist-params'
import type { Access as WorkspaceStatus, Domain } from '../../shared/loupist/bridge'
import {
  confirmTransition,
  focused,
  needsFocus,
  notify,
  sourceActions,
  type ControlInput
} from './desktop-controls'
import type { LiveQuotes } from './live-quotes'
import type { PortfolioReceipt } from '../../shared/loupist/portfolio'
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
    rooms: () => Iterable<{ workspace: string; current: () => boolean }>
    quotes: LiveQuotes
    onKnowledgeChanged: (workspace: string) => void
    isChatKnowledgeEnabled: (workspace: string, sessionId: string) => boolean | undefined
  }
) {
  const { scope, workspace, project } = access
  const { storage, signal } = deps
  const editor = desktopReader(access, signal)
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
  const bookChange = (receipt: PortfolioReceipt, request: PortfolioRequest) => {
    deps.quotes.portfolio(request, receipt)
    for (const target of deps.rooms()) {
      if (target.current()) {
        notify({
          domain: 'portfolio',
          workspace: target.workspace,
          cursor: receipt.cursor,
          requestId: receipt.requestId
        })
      }
    }
  }

  async function knowledge(
    req: KnowledgeRequest,
    live: () => boolean,
    lifetime: AbortSignal,
    desktop: boolean
  ) {
    const guarded = desktopReader({ ...access, current: live }, lifetime)
    return hub.run(req, live, lifetime, {
      world: () => worldStorageState(guarded),
      ...sourceActions(guarded, desktop, live),
      list: async () => (await sessionMcpServerList()).servers,
      setup: async () => {
        requireThat(req.action === 'connect', 'invalid_request')
        setup = req.preset
        changed('knowledge')
        return { status: 'approval_required', preset: setup }
      },
      builtin: async (request) => {
        return builtin(storage, scope, live, lifetime, publish).run(
          guarded,
          request,
          undefined,
          desktop
        )
      }
    })
  }

  async function dispatch(req: PortfolioRequest | KnowledgeRequest, a: Access, ctx?: RpcContext) {
    const parsed = PortfolioParams.safeParse(req)
    const live = ctx?.signal ? AbortSignal.any([signal, ctx.signal]) : signal
    const valid = () =>
      !live.aborted &&
      a.current() &&
      access.current() &&
      (!ctx ||
        !a.session ||
        (a.sessionAuthenticated() &&
          (parsed.success || deps.isChatKnowledgeEnabled(a.workspace, a.session) === true)))
    requireThat(valid(), 'denied')
    if (!ctx && needsFocus(req)) {
      focused()
    }
    const result = parsed.success
      ? await portfolio(
          storage,
          project,
          parsed.data,
          {
            current: valid,
            workspace: scope,
            signal: live
          },
          (receipt) => bookChange(receipt, parsed.data)
        )
      : await knowledge(KnowledgeParams.parse(req), valid, live, !ctx)
    requireThat(valid(), 'denied')
    return result
  }

  async function manage(input: ControlInput): Promise<WorkspaceStatus> {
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
    current: access.current,
    close() {
      desk.revoke()
      hub.clear()
      changed('knowledge', true)
      changed('portfolio', true)
    }
  }
}
