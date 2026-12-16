import { randomUUID } from 'node:crypto'
import { setImmediate } from 'node:timers/promises'
import { chartSummary } from './chart-summary'
import { publishChart } from './desktop-charts'
import { chartScope } from './investment-storage'
import { requireThat } from './contract'
import { importWorld, initializeWorld } from './world/publisher'
import type { RpcContext } from '../runtime/rpc/core'
import {
  KnowledgeParams,
  PortfolioParams,
  type KnowledgeRequest,
  type LensWorkspaceRequest,
  type PortfolioRequest
} from '../../shared/rpc-contract/loupist-params'
import type { Access as WorkspaceStatus, Domain } from '../../shared/loupist/bridge'
import {
  confirmTransition,
  focused,
  needsFocus,
  notify,
  type ControlInput
} from './desktop-controls'
import type { LiveQuotes } from './live-quotes'
import type { PortfolioReceipt } from '../../shared/loupist/portfolio'
import { builtin } from './knowledge/builtin'
import { importQueue } from './knowledge/ingest'
import { portfolio } from './portfolio/books'
import type { StorageClient } from './storage/client'
import { desktopReader, lensHost, type Access } from './workspace-access'

export function createWorkspaceRoom(
  access: Access,
  deps: {
    storage: StorageClient
    signal: AbortSignal
    rooms: () => Iterable<{ workspace: string; project: string; current: () => boolean }>
    quotes: LiveQuotes
    onKnowledgeChanged: (workspace: string) => void
    isChatKnowledgeEnabled: (workspace: string, sessionId: string) => boolean | undefined
  }
) {
  const { scope, workspace, project } = access
  const { storage, signal } = deps
  const editor = desktopReader(access, signal)
  const changed = (domain: Domain, revoked = false) => {
    if (domain === 'knowledge') {
      deps.onKnowledgeChanged(workspace)
    }
    notify({ workspace, domain, revoked })
  }
  const publish = () => changed('knowledge')
  const scopeKey = chartScope(project, workspace, access.instance, access.cwd)
  const imports = importQueue(storage, scopeKey, publish, (state) =>
    publishChart({
      workspace,
      scopeKey,
      cursor: state.cursor,
      objectRef: state.objectRef,
      summary: chartSummary(state),
      reveal: {}
    })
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
    if (req.action === 'ingest') {
      requireThat(!desktop, 'denied')
      return imports.run(
        req,
        (input, review, requestId) =>
          guarded('world', (context) => importWorld(context, { input, review, requestId })),
        live
      )
    }
    return builtin(storage, scope, live, lifetime, publish).run(guarded, req, undefined, desktop)
  }

  async function dispatch(
    req: PortfolioRequest | KnowledgeRequest | LensWorkspaceRequest,
    a: Access,
    ctx?: RpcContext
  ) {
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
    if ('lens' in req) {
      const { executeLens } = await import('./lens-wiki/service')
      requireThat(valid(), 'denied')
      const { action } = req.lens
      const read = [
        'status',
        'list',
        'search',
        'page.show',
        'backlinks',
        'check.list',
        'check.evaluate',
        'compare',
        'rules.get',
        'suggestion.list',
        'world.imports'
      ].includes(action)
      if (!ctx && !read) {
        focused()
      }
      const result = await executeLens(lensHost(a, live, ctx ? 'agent' : 'user', valid), req.lens)
      requireThat(valid(), 'denied')
      const preview =
        (action === 'import' || action === 'world.import') && req.lens.input?.previewOnly === true
      if (!read && !preview && action !== 'export' && action !== 'world.export') {
        const lensAlert = !!(
          result &&
          typeof result === 'object' &&
          'lensAlert' in result &&
          result.lensAlert === true
        )
        deps.onKnowledgeChanged(workspace)
        for (const room of deps.rooms()) {
          if (room.current() && room.project === project) {
            notify({ workspace: room.workspace, domain: 'knowledge', lensAlert })
          }
        }
      }
      return result
    }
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
    return { pending: domain === 'knowledge' ? await research.pending(editor) : [] }
  }

  return {
    workspace,
    worldOwner: JSON.stringify(['project', access.projectId]),
    project,
    manage,
    async refreshChecks() {
      // Wait until the writer closes its previous World visibility epoch.
      await setImmediate()
      const { onWorldCommit } = await import('./lens-wiki/service')
      return active() && (await onWorldCommit(lensHost(access, signal, 'user')))
    },
    dispatch,
    current: access.current,
    close() {
      imports.clear()
      changed('knowledge', true)
      changed('portfolio', true)
    }
  }
}
