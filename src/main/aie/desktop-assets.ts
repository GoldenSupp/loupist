import { createHash } from 'node:crypto'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import type { AssetDelivery } from '../../shared/desktop-assets'
import type { PortfolioTarget } from '../../shared/portfolio/desktop'
import { getTrustedUIRendererWebContents, isTrustedUIRendererMainFrame } from '../ipc/ui'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { mainProcessState } from '../startup/main-process-state'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { createAssetDeliveries } from './asset-delivery'
import { createAssetProfile } from './asset-session'
import { ownDesktopAssets } from './desktop-assets-lifetime'
import { createDesktopPortfolio } from './portfolio/desktop-portfolio'
import { paperCommand } from './portfolio/paper-book'

type Profile = ReturnType<typeof createAssetProfile>
type Session = NonNullable<ReturnType<Profile['connect']>>

type Lease = {
  close(): void
  session?: Session
  openingId: string
  owns(event: IpcMainInvokeEvent): boolean
  deliveries: ReturnType<typeof createAssetDeliveries>
}

function trusted({ sender, senderFrame }: IpcMainInvokeEvent) {
  return (
    !sender.isDestroyed() &&
    getTrustedUIRendererWebContents() === sender &&
    isTrustedUIRendererMainFrame({ sender, senderFrame })
  )
}

export function registerDesktopAssets(state: typeof mainProcessState) {
  const { store, activeOrcaProfile: active, profileStateAdmission: admission } = state
  const { runtime, orcaAccount: account } = state.core
  if (!store || !active || !admission || !runtime || !account) {
    return
  }
  const { profile, profileDirectory: directory } = active
  const { bindOwner } = createDesktopPortfolio(store, runtime, account)
  const assets = createAssetProfile(directory, () =>
    spawnWorkerThread(
      resolveWorkerThreadEntryPath(
        currentWorkerEntryLayout(__dirname),
        'asset-cache-worker-entry.js'
      ),
      { name: 'orca-asset-cache', workerData: { directory } }
    )
  )
  let stopped = false
  let connection: Lease | undefined
  const pending = new Set<Promise<AssetDelivery | null>>()

  const profileCurrent = () => {
    admission.assertActive()
    const auth = account.getAuthStatus()
    return (
      !stopped &&
      !state.isQuitting &&
      !isHostShuttingDown() &&
      state.store === store &&
      state.activeOrcaProfile === active &&
      state.profileStateAdmission === admission &&
      state.core.runtime === runtime &&
      state.core.orcaAccount === account &&
      store.getProfileStorageDirectory() === directory &&
      auth.activeProfileId === profile.id &&
      !auth.managedGate?.blocked &&
      !auth.credentialError &&
      !auth.cloud &&
      (auth.state === 'local' || auth.state === 'unconfigured')
    )
  }

  const open = async (event: IpcMainInvokeEvent, target: PortfolioTarget, openingId: string) => {
    connection?.close()
    const { sender, senderFrame } = event
    const { sessionId } = target
    const host = getStructuredAgentSessionHost()
    const row = host?.deps.store.getConversation(sessionId)
    if (
      !senderFrame ||
      !host ||
      !row ||
      !isOrcaSessionId(sessionId) ||
      target.paneTabId === target.sessionTabId ||
      !profileCurrent()
    ) {
      return null
    }
    const resolveOwner = () =>
      target.kind === 'project'
        ? store
            .getProjects()
            .find((project) => JSON.stringify(['project', project.id]) === target.owner)
        : store
            .getBots()
            .find(
              (bot) =>
                bot.id === target.owner &&
                !bot.projectId &&
                !bot.shareViewer &&
                bot.hostId === 'local' &&
                bot.chatSessionId === sessionId
            )
    const owner = resolveOwner()
    if (!owner) {
      return null
    }
    const cleanup: (() => void)[] = []
    const lease: Lease = {
      close,
      openingId,
      owns: (caller) =>
        caller.sender === sender && caller.senderFrame === senderFrame && trusted(caller),
      deliveries: createAssetDeliveries(
        () => connection === lease && lease.session?.current() === true
      )
    }
    connection = lease
    function close() {
      if (connection !== lease) {
        return
      }
      connection = undefined
      for (const stop of cleanup) {
        stop()
      }
      try {
        if (lease.session && trusted(event)) {
          senderFrame?.send('assets:revoked', lease.session.grantId)
        }
      } catch {
        // Navigation can detach the frame before notification.
      }
    }
    function navigation(details: { isMainFrame: boolean; isSameDocument: boolean }) {
      if (details.isMainFrame && !details.isSameDocument) {
        close()
      }
    }
    const valid = () =>
      connection === lease &&
      trusted(event) &&
      profileCurrent() &&
      resolveOwner()?.createdAt === owner.createdAt
    try {
      sender.on('did-start-navigation', navigation)
      sender.once('destroyed', close)
      sender.once('render-process-gone', close)
      cleanup.push(() => {
        sender.off('did-start-navigation', navigation)
        sender.off('destroyed', close)
        sender.off('render-process-gone', close)
      })
      cleanup.push(account.onSignOutStarted(close))
      const route = bindOwner(target, valid, close)
      if (!route) {
        return null
      }
      cleanup.push(route.close)
      if (!route.current()) {
        return null
      }
      const { journal } = await host.conversation(sessionId)
      if (!route.current()) {
        return null
      }
      const { epoch } = journal.cursor()
      const stopObserving = host.observeConversationPublications(sessionId, {
        next(event) {
          if (event.journal !== journal || event.cursor?.epoch !== epoch) {
            close()
          }
        },
        error: close
      })
      if (connection !== lease) {
        stopObserving()
        return null
      }
      cleanup.push(stopObserving)
      const current = () => {
        try {
          return route.current() && journal.cursor().epoch === epoch
        } catch {
          return false
        }
      }
      if (!current()) {
        return null
      }
      const installation = await readStoreInstallationId(
        runtime.getRuntimeId(),
        getCanonicalUserDataPath()
      )
      if (!installation || !current()) {
        return null
      }
      const scope = createHash('sha256')
        .update(
          JSON.stringify([
            'desktop-watchlist',
            installation,
            profile.id,
            profile.createdAt,
            target.kind,
            owner.id,
            owner.createdAt,
            row.location.workspaceId,
            target.instance,
            sessionId,
            row.createdAt,
            epoch
          ])
        )
        .digest('hex')
      const session = assets.connect({ scope, signal: route.signal, current, close })
      if (!session) {
        return null
      }
      lease.session = session
      return await session.request({ action: 'read', grantId: session.grantId })
    } finally {
      if (!lease.session) {
        close()
      }
    }
  }

  const request = async (
    event: IpcMainInvokeEvent,
    input: unknown,
    requestId: unknown
  ): Promise<AssetDelivery | null> => {
    try {
      if (!trusted(event) || stopped || typeof requestId !== 'string' || requestId.length !== 36) {
        return null
      }
      const parsed = paperCommand.safeParse(input)
      const reply =
        parsed.success && parsed.data.action === 'open'
          ? await open(event, parsed.data.target, requestId)
          : await connection?.session?.request(input)
      const lease = connection
      const session = lease?.session
      if (
        !reply ||
        !lease ||
        !session ||
        reply.grantId !== session.grantId ||
        !session.current() ||
        !trusted(event)
      ) {
        return null
      }
      const search =
        typeof input === 'object' &&
        input !== null &&
        'action' in input &&
        input.action === 'search'
      return lease.deliveries.issue(requestId, reply, search)
    } catch {
      return null
    }
  }

  ownDesktopAssets(async () => {
    stopped = true
    ipcMain.removeHandler('assets:request')
    ipcMain.removeHandler('assets:verifyDelivery')
    ipcMain.removeHandler('assets:release')
    connection?.close()
    await Promise.allSettled([...pending, assets.close()])
  })
  ipcMain.handle(
    'assets:verifyDelivery',
    (event, requestId: unknown, deliveryId: unknown, grantId: unknown) => {
      const lease = connection
      if (!lease?.session || lease.session.grantId !== grantId || !lease.owns(event)) {
        return null
      }
      return lease.deliveries.verify(requestId, deliveryId)
    }
  )
  ipcMain.handle('assets:release', (event, openingId: unknown) => {
    if (connection && connection.openingId === openingId && connection.owns(event)) {
      connection.close()
    }
  })
  ipcMain.handle('assets:request', (event, input: unknown, requestId: unknown) => {
    if (pending.size >= 16) {
      return null
    }
    const task = request(event, input, requestId)
    pending.add(task)
    void task.finally(() => pending.delete(task))
    return task
  })
}
