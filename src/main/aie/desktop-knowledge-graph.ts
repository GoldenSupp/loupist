import { settingsOwner } from './view-settings/owner'
import { isDeepStrictEqual as same } from 'node:util'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { id } from '../../shared/rpc-contract/aie-execution-params'
import { isBotsProjectGroup } from '../bots/bot-home'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import {
  readCallerStoreInstallationId,
  readExistingHostInstallationId
} from '../runtime/hosts/platform-probe/host-descriptor'
import type { mainProcessState } from '../startup/main-process-state'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import { key, requireThat } from './contract'
import { desktopKnowledgeSignal, runDesktopKnowledge } from './desktop-knowledge-lifetime'
import type { GraphDestination, GraphLease, SubscribeDesktopGraph } from './graph/desktop'
import { freeze } from './graph/publication'
import type { GraphAuthority } from './graph/reader'
import { graphSession } from './graph/reader'
import type { Identity } from './knowledge-boundary'
import type { KnowledgeSession } from './knowledge-operations'
import { paperAuthority } from './portfolio/paper-authority'
import { observeView } from './view-settings/store'
import type { registerProfileKnowledge } from './receipt-client'

export type { GraphPacket, GraphLease, SubscribeDesktopGraph } from './graph/desktop'
type State = typeof mainProcessState
type Client = ReturnType<typeof registerProfileKnowledge<() => KnowledgeSession | undefined>>
export type WorldContext = {
  identity: Identity
  profileId: string
  scope: GraphDestination
  client: Client
  signal: AbortSignal
  check(): void
}
type Publisher = {
  signal: AbortSignal
  resolve(context: WorldContext): GraphAuthority | undefined | Promise<GraphAuthority | undefined>
}
let installed:
  | {
      state: State
      client: Client
      profile: State['activeOrcaProfile']
      admission: State['profileStateAdmission']
      store: State['store']
    }
  | undefined
let publisher: Publisher | undefined

export function installDesktopGraph(state: State, client: Client) {
  const { activeOrcaProfile: profile, profileStateAdmission: admission, store } = state
  requireThat(
    !installed && !desktopKnowledgeSignal.aborted && profile && admission && store,
    'unavailable'
  )
  admission.assertActive()
  installed = { state, client, profile, admission, store }
  desktopKnowledgeSignal.addEventListener(
    'abort',
    () => {
      installed = undefined
      publisher = undefined
    },
    { once: true }
  )
}

// A trusted local editor owns this port and must abort before replacing any grant.
export function connectReviewedGraphs(port: Publisher) {
  requireThat(installed && !publisher && !port.signal.aborted, 'unavailable')
  publisher = port
  port.signal.addEventListener(
    'abort',
    () => {
      if (publisher === port) {
        publisher = undefined
      }
    },
    { once: true }
  )
}

async function openContext(lease: GraphLease) {
  const registration = installed
  requireThat(registration, 'unavailable')
  const { state, client, profile, admission, store } = registration
  const host = getStructuredAgentSessionHost()
  const { orcaAccount: account, runtime } = state.core
  requireThat(profile && admission && store && host && account && runtime, 'denied')
  const profileId = profile.profile.id
  const controller = new AbortController()
  const stop = () => controller.abort()
  const signal = AbortSignal.any([controller.signal, lease.signal, desktopKnowledgeSignal])
  const cleanups: (() => void)[] = []
  const cleanup = () => {
    for (const close of cleanups.splice(0)) {
      close()
    }
  }
  try {
    const { view } = lease
    const target = structuredClone(lease.target)
    const { viewer, workspace, sessionId, kind, owner, instance, agent } = target
    const scope: GraphDestination = {
      viewer,
      host: 'local',
      kind,
      owner,
      workspace,
      sessionId,
      view,
      ...(instance === undefined ? {} : { instance })
    }
    requireThat(
      (view === 'world' || view === 'lens') &&
        isOrcaSessionId(sessionId) &&
        target.paneTabId !== target.sessionTabId &&
        !signal.aborted &&
        lease.current() === true,
      'denied'
    )
    const initial = paperAuthority(target, store, host, account.getAuthStatus(), isBotsProjectGroup)
    const row = host.deps.store.getConversation(sessionId)
    requireThat(initial && row, 'denied')
    const fence = row.currentFence
    const runtimeId = runtime.getRuntimeId()
    const resolveOwner = () => settingsOwner(store, target, sessionId)
    const project = resolveOwner()
    requireThat(project, 'denied')
    const profileCreatedAt = profile.profile.createdAt
    const createdAt = project.createdAt
    let cursorCurrent: (() => boolean) | undefined
    function check() {
      const auth = account?.getAuthStatus()
      requireThat(
        !signal.aborted &&
          installed === registration &&
          host &&
          store &&
          runtime &&
          profile &&
          admission &&
          account &&
          auth &&
          !auth.cloud &&
          (auth.state === 'local' || auth.state === 'unconfigured') &&
          auth.activeProfileId === profileId &&
          !state.isQuitting &&
          !isHostShuttingDown() &&
          state.store === store &&
          state.profileStateAdmission === admission &&
          state.activeOrcaProfile === profile &&
          profile.profile.id === profileId &&
          profile.profile.createdAt === profileCreatedAt &&
          resolveOwner()?.createdAt === createdAt &&
          profile.profile.kind === 'local' &&
          profile.index.activeProfileId === profileId &&
          profile.profileDirectory === store.getProfileStorageDirectory() &&
          state.core.orcaAccount === account &&
          state.core.runtime === runtime &&
          runtime.getRuntimeId() === runtimeId &&
          host === getStructuredAgentSessionHost() &&
          runtime.chatTabPersonOf(sessionId) === 'owner' &&
          !runtime.teammateChatTabSessionIds().has(sessionId) &&
          lease.view === view &&
          same(lease.target, target) &&
          lease.current() === true &&
          (!cursorCurrent || cursorCurrent()) &&
          paperAuthority(target, store, host, auth, isBotsProjectGroup) === initial,
        'denied'
      )
      admission.assertActive()
      signal.throwIfAborted()
    }
    check()
    cleanups.push(account.onSignOutStarted(stop))
    cleanups.push(
      await observeView(
        {
          directory: profile.profileDirectory,
          profileId,
          profileCreatedAt,
          kind,
          id: project.id,
          createdAt
        },
        view,
        stop
      )
    )
    check()
    const { journal } = await host.conversation(sessionId)
    check()
    const { epoch } = journal.cursor()
    cursorCurrent = () => journal.cursor().epoch === epoch
    cleanups.push(
      host.observeConversationPublications(sessionId, {
        next(event) {
          if (event.journal !== journal || event.cursor?.epoch !== epoch) {
            stop()
          }
        },
        error: stop
      })
    )
    check()
    const root = getCanonicalUserDataPath()
    const hostId = await (runtimeId
      ? readCallerStoreInstallationId(runtimeId, root)
      : readExistingHostInstallationId(root))
    check()
    requireThat(hostId, 'unavailable')
    const viewerId = key('knowledge.local.viewer', profileId, profile.profile.createdAt, hostId)
    const actor: Identity = {
      actor: 'user',
      ownerKind: kind === 'project' ? 'project' : 'standaloneBot',
      sessionId,
      epoch,
      storeWorkspaceId: key('knowledge.workspace', workspace, instance),
      principal: {
        hostId,
        projectId: id.parse(project.id),
        workspaceId: workspace,
        viewerId,
        callerKey: key('knowledge.graph', view, viewerId, sessionId, agent, epoch, fence)
      }
    }
    const context = Object.freeze({
      identity: freeze(actor),
      profileId,
      scope: freeze(scope),
      client,
      signal,
      check
    })
    check()
    signal.addEventListener('abort', cleanup, { once: true })
    return { context, stop }
  } catch {
    stop()
    cleanup()
    throw new Error('denied')
  }
}

export async function withWorldContext<T>(
  lease: GraphLease,
  callback: (context: WorldContext) => Promise<T>
) {
  const { context, stop } = await openContext(lease)
  try {
    context.check()
    const result = await callback(context)
    context.check()
    return result
  } finally {
    stop()
  }
}

export const subscribeDesktopGraph: SubscribeDesktopGraph = async (lease, deliver, withdraw) => {
  const source = publisher
  if (!source) {
    return false
  }
  let dispose: (() => void) | undefined
  let visible = false
  try {
    const { context, stop } = await openContext({
      ...lease,
      signal: AbortSignal.any([lease.signal, source.signal])
    })
    dispose = stop
    const { signal, client, check } = context
    check()
    const access = await source.resolve(context)
    check()
    requireThat(access && !access.signal.aborted, 'denied')
    const current = graphSession(context, access, stop)
    await runDesktopKnowledge(() =>
      client.bind(current, signal).readGraph({
        deliver(packet) {
          check()
          requireThat(!visible && !access.signal.aborted, 'denied')
          visible = true
          deliver(packet)
        },
        withdraw() {
          stop()
          if (visible) {
            visible = false
            withdraw()
          }
        }
      })
    )
    requireThat(visible && current(), 'denied')
    check()
    return true
  } catch {
    dispose?.()
    return false
  }
}
