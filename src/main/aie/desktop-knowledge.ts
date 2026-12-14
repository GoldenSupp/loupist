import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { app, type BrowserWindow } from 'electron'
import type { PortfolioTarget, KnowledgeOutcome as Result } from '../../shared/portfolio/desktop'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { mainProcessState } from '../startup/main-process-state'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import { key, requireThat } from './contract'
import { installDesktopGraph } from './desktop-knowledge-graph'
import { knowledgeConsent } from './desktop-knowledge-consent'
import { id } from '../../shared/rpc-contract/aie-execution-params'
import { desktopKnowledgeSignal, runDesktopKnowledge } from '../loupist/lifetime'
import { desktopKnowledgeResources } from './desktop-knowledge-resources'
import { admittedKnowledgeSession, localFields, localSetupPolicy } from './desktop-knowledge-policy'
import type { Identity } from './knowledge-boundary'
import type { KnowledgeSession, Scope } from './knowledge-operations'
import { registerProfileKnowledge } from './receipt-client'
import { installWorldPublisher, invalidateWorldConfiguration } from './world/publisher'

type Route = {
  target: PortfolioTarget
  window: BrowserWindow
  signal: AbortSignal
  // Owned by the main Setup lease. Checks the frame, host record, local catalog and tab ownership.
  current(): boolean
}
type Context = () => KnowledgeSession | undefined
type State = typeof mainProcessState
let desktop: ReturnType<typeof install> | undefined

function install(
  state: State,
  profileId: string,
  directory: string,
  addonPath: string,
  addonSha256: string
) {
  const admission = state.profileStateAdmission
  const active = state.activeOrcaProfile
  const store = state.store
  requireThat(
    admission &&
      active &&
      store &&
      active.profile.id === profileId &&
      active.profileDirectory === directory &&
      store.getProfileStorageDirectory() === directory,
    'denied'
  )
  const assertAdmission = () => {
    requireThat(
      !desktopKnowledgeSignal.aborted &&
        !isHostShuttingDown() &&
        !state.isQuitting &&
        state.store === store &&
        state.activeOrcaProfile === active &&
        state.profileStateAdmission === admission &&
        store.getProfileStorageDirectory() === directory,
      'denied'
    )
    admission.assertActive()
  }
  assertAdmission()
  const heads = new Set<string>()
  const client = registerProfileKnowledge<Context>(directory, {
    profileId,
    addonPath,
    addonSha256,
    desktopSetup: true,
    current: (resolve) => resolve(),
    invalidate: invalidateWorldConfiguration(heads)
  })

  try {
    installDesktopGraph(state, client)
    installWorldPublisher()
  } catch {
    // An unavailable read adapter must not disable private Setup.
  }

  const setup = async (route: Route, raw: unknown): Promise<Result> => {
    const controller = new AbortController()
    const revoke = () => controller.abort()
    const signal = AbortSignal.any([controller.signal, route.signal, desktopKnowledgeSignal])
    const cleanups: (() => void)[] = []
    try {
      signal.throwIfAborted()
      const labels = localFields.parse(raw)
      const { target, window } = route
      const { sessionId, workspace, agent } = target
      const host = getStructuredAgentSessionHost()
      const account = state.core.orcaAccount
      const runtime = state.core.runtime
      requireThat(
        host &&
          account &&
          runtime &&
          isOrcaSessionId(sessionId) &&
          !sessionId.startsWith('bot-group-') &&
          target.paneTabId !== target.sessionTabId &&
          window.isFocused() &&
          route.current(),
        'denied'
      )
      const { profile } = active
      const owner =
        target.kind === 'bot'
          ? store
              .getBots()
              .find(
                (bot) =>
                  bot.id === target.owner &&
                  bot.chatSessionId === sessionId &&
                  bot.hostId === 'local' &&
                  !bot.projectId &&
                  !bot.shareViewer
              )
          : store
              .getProjects()
              .find((project) => JSON.stringify(['project', project.id]) === target.owner)
      requireThat(owner, 'denied')
      const ownerKind = target.kind === 'bot' ? 'standaloneBot' : 'project'
      const name = 'displayName' in owner ? owner.displayName : owner.name
      const projectId = id.parse(owner.id)
      requireThat(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name), 'denied')
      const initial = host.deps.store.getConversation(sessionId)
      requireThat(initial, 'denied')
      const authentic = () => {
        if (
          signal.aborted ||
          state.core.runtime !== runtime ||
          state.core.orcaAccount !== account ||
          window.isDestroyed() ||
          host !== getStructuredAgentSessionHost() ||
          !route.current()
        ) {
          return false
        }
        const auth = account.getAuthStatus()
        const row = host.deps.store.getConversation(sessionId)
        return (
          !auth.cloud &&
          (auth.state === 'local' || auth.state === 'unconfigured') &&
          auth.activeProfileId === profileId &&
          !auth.managedGate?.blocked &&
          !auth.credentialError &&
          !!row &&
          row.sessionId === sessionId &&
          row.createdAt === initial.createdAt &&
          row.currentFence === initial.currentFence &&
          row.reopenedAt === initial.reopenedAt &&
          row.provider === agent &&
          row.location.workspaceId === workspace &&
          isNativeLocalLocation(row.location) &&
          host.getSessionTabId(sessionId) === target.sessionTabId &&
          host.deps.sessionMembershipCurrent?.(sessionId) === true &&
          !signal.aborted
        )
      }
      const current = admittedKnowledgeSession(controller, authentic, assertAdmission)
      const check = () => {
        requireThat(current(), 'denied')
      }
      check()
      cleanups.push(account.onSignOutStarted(revoke))
      const { journal } = await host.conversation(sessionId)
      check()
      const { epoch } = journal.cursor()
      cleanups.push(
        host.observeConversationPublications(sessionId, {
          next(event) {
            if (event.journal !== journal || event.cursor?.epoch !== epoch) {
              revoke()
            }
          },
          error: revoke
        })
      )
      check()
      const bytes = await readFile(addonPath, { signal })
      check()
      requireThat(createHash('sha256').update(bytes).digest('hex') === addonSha256, 'unavailable')
      const consent = knowledgeConsent(
        window,
        check,
        { ownerKind, name, projectId, profileId, sessionId },
        labels
      )
      const grants = await consent.permissions(signal)
      check()
      if (!grants.access || !grants.retain || !grants.draft) {
        return 'declined'
      }
      const hostId = await readStoreInstallationId(
        runtime.getRuntimeId(),
        getCanonicalUserDataPath()
      )
      check()
      requireThat(hostId, 'unavailable')
      const scope: Scope = { hostId, projectId, ownerKind }
      const address = key('knowledge.configured', scope)
      requireThat(!heads.has(address), 'conflict')
      const viewerId = key('knowledge.local.viewer', profileId, profile.createdAt, hostId)
      const identity = (actor: Identity['actor']): Identity => ({
        actor,
        ownerKind,
        sessionId,
        epoch,
        storeWorkspaceId: key('knowledge.workspace', workspace, target.instance),
        principal: {
          hostId,
          projectId,
          workspaceId: workspace,
          viewerId,
          callerKey: key(
            'knowledge.setup',
            actor,
            viewerId,
            sessionId,
            agent,
            epoch,
            initial.currentFence
          )
        }
      })
      const creator = identity('agent')
      const policy = localSetupPolicy(
        {
          profileId,
          signal,
          current,
          grants,
          creator,
          user: identity('user'),
          approve: consent.approve
        },
        labels
      )
      const stage = client.bind(policy.stage, signal)
      await stage.remember(policy.refs, policy.value)
      check()
      const draft = await stage.port.stage(creator.principal, policy.input)
      check()
      const decision = await client
        .bind(policy.review(draft.draftId), signal)
        .requestDecision(draft.draftId)
      check()
      return decision.status
    } finally {
      revoke()
      for (const stop of cleanups) {
        stop()
      }
    }
  }
  return { setup, assertAdmission }
}

export async function registerDesktopKnowledge(state: State) {
  if (
    desktop ||
    desktopKnowledgeSignal.aborted ||
    !['darwin', 'win32'].includes(process.platform) ||
    (!app.isPackaged && !process.env.LOUPIST_DEV_KNOWLEDGE_SHA256) ||
    state.isServeMode
  ) {
    return
  }
  try {
    const { profileId, directory, addonPath, addonSha256 } = await desktopKnowledgeResources(state)
    desktopKnowledgeSignal.throwIfAborted()
    desktop = install(state, profileId, directory, addonPath, addonSha256)
    if (!app.isPackaged && process.env.ORCA_STARTUP_DIAGNOSTICS === '1') {
      console.info('[startup] Registered local knowledge services')
    }
    desktopKnowledgeSignal.addEventListener(
      'abort',
      () => {
        desktop = undefined
      },
      { once: true }
    )
  } catch {
    // Missing or incompatible local provisioning must leave normal execution receipts usable.
  }
}

export function assertDesktopGraphAdmission() {
  requireThat(desktop, 'unavailable')
  desktop.assertAdmission()
}

export async function setupDesktopKnowledge(route: Route, proposal: unknown): Promise<Result> {
  try {
    const host = desktop
    if (!host) {
      return 'unavailable'
    }
    const result = await runDesktopKnowledge(() => host.setup(route, proposal))
    requireThat(!route.signal.aborted && route.current() && desktop === host, 'denied')
    host.assertAdmission()
    return result
  } catch {
    return 'unavailable'
  }
}
