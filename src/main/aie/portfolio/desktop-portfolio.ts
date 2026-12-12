import { settingsRoutes, type SettingsRoute } from '../view-settings/routes'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import * as z from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  validFieldLabel,
  type KnowledgeOutcome,
  type PortfolioReply,
  type PortfolioTarget
} from '../../../shared/portfolio/desktop'
import type { OrcaAccountService } from '../../orca-profiles/orca-account-service'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { chatPersonOf } from '../../bots/team-share/chat-tab-person'
import { isBotsProjectGroup } from '../../bots/bot-home'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { onTeamCapabilitiesInvalidated } from '../../orca-profiles/cloud-auth/active-team-capabilities'
import { onOrcaCloudSessionInvalidated } from '../../orca-profiles/cloud-session/profile-cloud-session-invalidation'
import {
  savedWorkspaceCatalog,
  WORKTREE_METADATA_DOMAINS
} from '../../persistence/profile-save-domains'
import { ownerEvidence } from './owner-evidence'
import { paperAuthority } from './paper-authority'
import { openPaperBook, paperCommand } from './paper-book'

const labels = lazyZodSchema(() => {
  const label = z.string().refine(validFieldLabel)
  return z
    .strictObject({ world: label.optional(), lens: label.optional() })
    .refine((v) => !!(v.world || v.lens))
})

export function createDesktopPortfolio(
  store: Store,
  runtime: OrcaRuntimeService,
  account: OrcaAccountService
) {
  let active: ReturnType<typeof openPaperBook> = null

  type Route = { signal: AbortSignal; current: () => boolean; close: () => void }
  let setup: SettingsRoute | null = null
  function bind(
    target: PortfolioTarget,
    currentFrame: () => boolean,
    onClose: () => void
  ): Route | null {
    if (target.paneTabId === target.sessionTabId) {
      return null
    }
    const host = getStructuredAgentSessionHost()
    if (!host) {
      return null
    }
    const { sessionId } = target
    const crew = runtime.getCrewReadModelHost()
    const database = crew.getOrchestrationDb() ?? runtime.getExistingOrchestrationDbForReceipts()
    const resolve = () => {
      if (
        !database ||
        !currentFrame() ||
        host !== getStructuredAgentSessionHost() ||
        runtime.getOrchestrationDb() !== database
      ) {
        return null
      }
      const authority = paperAuthority(
        target,
        store,
        host,
        account.getAuthStatus(),
        isBotsProjectGroup
      )
      if (!authority || runtime.teammateChatTabSessionIds().has(sessionId)) {
        return null
      }
      const evidence = ownerEvidence(runtime, target)
      if (!evidence) {
        return null
      }
      const { starter, tab } = chatPersonOf(runtime, store.getBots(), sessionId)
      return starter === 'owner' && tab === 'owner' ? JSON.stringify([authority, evidence]) : null
    }
    let identity: string | null
    try {
      identity = resolve()
    } catch {
      return null
    }
    if (!identity) {
      return null
    }
    const lifetime = new AbortController()
    const cleanups: (() => void)[] = []
    const close = () => {
      if (lifetime.signal.aborted) {
        return
      }
      lifetime.abort()
      for (const stop of cleanups) {
        stop()
      }
      onClose()
    }
    function check() {
      if (lifetime.signal.aborted) {
        return
      }
      try {
        if (crew.getOrchestrationDb() !== database || resolve() !== identity) {
          close()
        }
      } catch {
        close()
      }
    }
    try {
      cleanups.push(onStructuredAgentSessionHostChanged(close))
      cleanups.push(crew.orchestrationDbChanges.subscribe(check))
      cleanups.push(onTeamCapabilitiesInvalidated(close))
      cleanups.push(onOrcaCloudSessionInvalidated(close))
      cleanups.push(account.onSignOutStarted(close))
      cleanups.push(
        host.deps.store.onRecordsChanged((ids, tabsChanged) => {
          if (tabsChanged || ids.includes(sessionId)) {
            check()
          }
        })
      )
      cleanups.push(
        store.onStateWritten((domains) => {
          if (
            savedWorkspaceCatalog(domains) ||
            domains?.some(
              (key) =>
                key.startsWith('bot') || WORKTREE_METADATA_DOMAINS.some((domain) => domain === key)
            )
          ) {
            check()
          }
        })
      )
    } catch {
      close()
      return null
    }
    function current() {
      if (!lifetime.signal.aborted) {
        check()
      }
      return !lifetime.signal.aborted
    }
    return { close, current, signal: lifetime.signal }
  }

  function open(
    target: PortfolioTarget,
    currentFrame: () => boolean,
    revoked: (id: string) => void
  ) {
    const route = bind(target, currentFrame, () => {})
    if (!route) {
      return null
    }
    const book = openPaperBook(target, route.current, route.signal)
    if (!book) {
      route.close()
      return null
    }
    active?.source.close()
    setup?.close()
    active = book
    const { source } = book
    const grantId = source.current.grantId
    source.signal.addEventListener(
      'abort',
      () => {
        if (active === book) {
          active = null
        }
        route.close()
        revoked(grantId)
      },
      { once: true }
    )
    return book.run({ action: 'read', grantId })
  }

  return {
    // For other main-process callers. The caller owns disposal and any separate action consent.
    bindOwner: bind,
    close() {
      active?.source.close()
      setup?.close()
    },
    prepareKnowledge(value: unknown, currentFrame: () => boolean, revoked: (id: string) => void) {
      const parsed = paperCommand.safeParse({ action: 'open', target: value })
      if (!parsed.success || parsed.data.action !== 'open') {
        return null
      }
      const { target } = parsed.data
      const id = randomUUID()
      const route = bind(target, currentFrame, () => {
        if (setup?.id === id) {
          setup = null
          revoked(id)
        }
      })
      if (!route) {
        return null
      }
      active?.source.close()
      setup?.close()
      setup = { ...route, target, id, used: false }
      return id
    },
    ...settingsRoutes({ store, runtime, account }, () => setup),
    async setupKnowledge(
      id: unknown,
      proposal: unknown,
      window: BrowserWindow
    ): Promise<KnowledgeOutcome> {
      const route = setup
      if (!route || route.id !== id || route.used || route.settings) {
        return 'unavailable'
      }
      route.used = true
      const current = () => setup === route && !window.isDestroyed() && route.current()
      try {
        const fields = labels.safeParse(proposal)
        if (!fields.success || !current()) {
          return 'unavailable'
        }
        const { setupDesktopKnowledge } = await import('../desktop-knowledge')
        if (!current()) {
          return 'unavailable'
        }
        const result = await setupDesktopKnowledge(
          { target: route.target, signal: route.signal, current, window },
          fields.data
        )
        return current() ? result : 'unavailable'
      } catch {
        return 'unavailable'
      } finally {
        if (setup === route) {
          setup = null
        }
        route.close()
      }
    },
    request(
      value: unknown,
      currentFrame: () => boolean,
      revoked: (grantId: string) => void
    ): PortfolioReply | null {
      try {
        if (!currentFrame()) {
          return null
        }
        const parsed = paperCommand.safeParse(value)
        if (!parsed.success) {
          return null
        }
        const command = parsed.data
        if (command.action === 'open') {
          return open(command.target, currentFrame, revoked)
        }
        if (command.action === 'close' && setup && command.grantId === setup.id) {
          setup.close()
          return null
        }
        return active?.run(command) ?? null
      } catch {
        active?.source.close()
        return null
      }
    }
  }
}
