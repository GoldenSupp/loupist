import type { AutomationService } from '../automations/automation-service'
import { installDesktopSetup } from '../aie/agent-setup/offer'
import { ipcMain, type WebFrameMain, type WebContents, type IpcMainInvokeEvent } from 'electron'
import type { connectWorldEditor } from './world-editor'
import type { createGraphChannel } from './knowledge-graph'
import type { PortfolioReply } from '../../shared/portfolio/desktop'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrcaAccountService } from '../orca-profiles/orca-account-service'
import type { createSavedChannel } from '../aie/portfolio/saved-channel'
import type { createDesktopPortfolio } from '../aie/portfolio/desktop-portfolio'
import { getTrustedUIRendererWindow, isTrustedUIRendererMainFrame } from './ui'

type Service = ReturnType<typeof createDesktopPortfolio>
type Revoke = (grantId: string) => void
type Connection = {
  holdings?: ReturnType<AutomationService['holdings']['bind']>
  frame: WebFrameMain
  dispose: () => void
  ready: Promise<Service>
  editor?: ReturnType<typeof connectWorldEditor>
  saved?: Promise<ReturnType<typeof createSavedChannel>>
  graph?: ReturnType<typeof createGraphChannel>
  opening?: { attempt: string; grantId: string }
}

function trusted(sender: WebContents, frame: WebFrameMain | null) {
  return (
    isTrustedUIRendererMainFrame({ sender, senderFrame: frame }) &&
    getTrustedUIRendererWindow()?.webContents === sender
  )
}

export function registerPortfolioHandlers(
  store: Store,
  runtime: OrcaRuntimeService,
  account: OrcaAccountService,
  automations?: AutomationService
) {
  installDesktopSetup(() => import('../aie/agent-setup/registration'))
  let current: Connection | null = null
  function connect(sender: WebContents, frame: WebFrameMain) {
    const ready = import('../aie/portfolio/desktop-portfolio').then(({ createDesktopPortfolio }) =>
      createDesktopPortfolio(store, runtime, account)
    )
    function dispose() {
      if (current?.dispose !== dispose) {
        return
      }
      current.holdings?.close()
      const editor = current.editor
      void current.saved?.then(
        (channel) => channel.close(),
        () => {}
      )
      const graph = current.graph
      current = null
      editor?.close()
      graph?.close()
      sender.off('did-start-navigation', navigation)
      sender.off('destroyed', dispose)
      sender.off('render-process-gone', dispose)
      void ready.then(
        (service) => service.close(),
        () => {}
      )
    }
    function navigation(details: { isMainFrame: boolean; isSameDocument: boolean }) {
      if (details.isMainFrame && !details.isSameDocument) {
        dispose()
      }
    }
    sender.on('did-start-navigation', navigation)
    sender.once('destroyed', dispose)
    sender.once('render-process-gone', dispose)
    return { frame, dispose, ready }
  }
  async function invoke(
    { sender, senderFrame }: IpcMainInvokeEvent,
    run: (service: Service, valid: () => boolean, revoke: Revoke, connection: Connection) => unknown
  ) {
    if (!senderFrame || !trusted(sender, senderFrame)) {
      return null
    }
    if (!current || current.frame !== senderFrame) {
      current?.dispose()
      current = connect(sender, senderFrame)
    }
    const connection = current
    const valid = () => current === connection && trusted(sender, senderFrame)
    const revoke = (id: string) => {
      const attempt = connection.opening?.grantId === id ? connection.opening.attempt : undefined
      if (attempt) {
        connection.opening = undefined
      }
      if (valid()) {
        connection.frame.send('portfolio:revoked', id, attempt)
      }
    }
    try {
      const service = await connection.ready
      if (!valid()) {
        return null
      }
      const result = await run(service, valid, revoke, connection)
      return valid() ? result : null
    } catch {
      connection.dispose()
      return null
    }
  }

  ipcMain.handle('knowledgeGraph:request', (event, command: unknown) =>
    invoke(event, async (service, valid, _revoke, connection) => {
      try {
        if (!connection.graph) {
          const { connectGraph } = await import('./knowledge-graph-connection')
          if (!valid()) {
            return null
          }
          connection.graph ??= connectGraph(service.bindOwner, valid, (update) =>
            connection.frame.send('knowledgeGraph:update', update)
          )
        }
        return await connection.graph.request(command)
      } catch {
        return null
      }
    })
  )

  ipcMain.handle('worldProcessing:request', async (event, request: unknown) => {
    const result = await invoke(event, (_service, _valid, _revoke, connection) =>
      connection.editor?.process(request)
    )
    return result ?? { ok: false, reason: 'unavailable' }
  })

  ipcMain.handle('worldEditor:request', async (event, request: unknown) => {
    const result = await invoke(event, async (service, valid, _revoke, connection) => {
      if (!connection.editor) {
        const { connectWorldEditor } = await import('./world-editor')
        const window = getTrustedUIRendererWindow()
        if (!window || !valid()) {
          return null
        }
        connection.editor ??= connectWorldEditor(service.bindOwner, valid, window, (paneTabId) =>
          connection.frame.send('worldEditor:invalidate', paneTabId)
        )
      }
      return connection.editor.request(request)
    })
    return result ?? { ok: false, reason: 'unavailable' }
  })

  // A renderer can cancel its own pending delivery before it knows the main-issued grant.
  function issue(
    event: IpcMainInvokeEvent,
    attempt: unknown,
    start: (
      service: Service,
      valid: () => boolean,
      revoke: Revoke
    ) => PortfolioReply | string | null
  ) {
    if (
      attempt !== undefined &&
      (typeof attempt !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(attempt))
    ) {
      return null
    }
    return invoke(event, (service, valid, revoke, connection) => {
      const result = start(service, valid, revoke)
      const grantId = typeof result === 'string' ? result : result?.view.scope.grantId
      if (attempt && grantId) {
        connection.opening = { attempt, grantId }
      }
      return result
    })
  }

  ipcMain.handle('automations:holdingRule', (event, raw: unknown) =>
    invoke(event, async (_service, valid, _revoke, connection) => {
      const { createHoldingHost } = await import('../aie/holding-rule/host')
      if (!valid() || !getTrustedUIRendererWindow()?.isFocused()) {
        return 'offline'
      }
      connection.holdings ??= automations?.holdings.bind(createHoldingHost)
      return connection.holdings?.control(raw) ?? 'offline'
    })
  )
  ipcMain.handle('portfolio:saved', (event, raw: unknown, attempt?: unknown) =>
    invoke(event, async (service, valid, _revoke, connection) => {
      connection.saved ??= import('../aie/portfolio/saved-channel').then(({ createSavedChannel }) =>
        createSavedChannel(
          async (target, signal, close) => {
            const { openSavedProfile } = await import('../aie/portfolio/saved-profile')
            const window = getTrustedUIRendererWindow()
            if (!window || !valid() || signal.aborted) {
              throw new Error('denied')
            }
            return openSavedProfile(
              [store, runtime, account],
              service.bindOwner,
              window,
              valid,
              target,
              signal,
              close
            )
          },
          (id, opening) => {
            if (valid()) {
              connection.frame.send('portfolio:revoked', id, opening)
            }
          },
          (observation) => {
            const parent = getTrustedUIRendererWindow()
            if (!parent || !valid() || !observation.current()) {
              return
            }
            if (
              connection.holdings?.receive(parent, observation) ||
              !observation.view.positions.length
            ) {
              return
            }
            void import('../aie/saved-preview')
              .then(({ createSavedPreview }) => {
                const window = getTrustedUIRendererWindow()
                if (window && valid() && observation.current()) {
                  return createSavedPreview(window)(observation)
                }
                return undefined
              })
              .catch(() => {})
          }
        )
      )
      const channel = await connection.saved
      return valid() ? channel.request(raw, attempt) : null
    })
  )
  ipcMain.handle('portfolio:verifySaved', (event, id: unknown, delivery: unknown) =>
    invoke(
      event,
      async (_service, valid, _revoke, connection) =>
        (await connection.saved)?.verify(id, delivery) === true && valid()
    )
  )

  ipcMain.handle('portfolio:verifyDelivery', (event, grantId: unknown, revision: unknown) =>
    invoke(event, (service, valid, revoke) => {
      const current = service.request({ action: 'read', grantId }, valid, revoke)
      return !!current && (current.view.head?.revision ?? 0) === revision
    })
  )
  ipcMain.handle('portfolio:cancelPending', (event, attempt: unknown) =>
    invoke(event, (service, valid, revoke, connection) => {
      void connection.saved?.then(
        (channel) => channel.cancel(attempt),
        () => {}
      )
      const opening = connection.opening
      if (opening && opening.attempt === attempt) {
        connection.opening = undefined
        service.request({ action: 'close', grantId: opening.grantId }, valid, revoke)
      }
    })
  )
  ipcMain.handle('portfolio:paper', (event, value: unknown, attempt?: unknown) =>
    issue(
      event,
      value && typeof value === 'object' && 'action' in value && value.action === 'open'
        ? attempt
        : undefined,
      (service, valid, revoke) => service.request(value, valid, revoke)
    )
  )
  ipcMain.handle('portfolio:prepareKnowledge', (event, target: unknown, attempt?: unknown) =>
    issue(event, attempt, (service, valid, revoke) =>
      service.prepareKnowledge(target, valid, revoke)
    )
  )
  ipcMain.handle('portfolio:setupKnowledge', (event, id: unknown, proposal: unknown) =>
    invoke(event, (service) => {
      const window = getTrustedUIRendererWindow()
      return window ? service.setupKnowledge(id, proposal, window) : 'unavailable'
    })
  )
  ipcMain.handle('portfolio:knowledgeViews', (event, scope: unknown) =>
    invoke(event, (service) => service.knowledgeViews(scope))
  )
  ipcMain.handle('portfolio:knowledgeSettings', (event, id: unknown, command: unknown) =>
    invoke(event, (service) => {
      const window = getTrustedUIRendererWindow()
      return window ? service.knowledgeSettings(id, command, window) : null
    })
  )
  ipcMain.handle('portfolio:verifySettings', (event, id: unknown) =>
    invoke(event, (service) => service.verifySettings(id))
  )
}
