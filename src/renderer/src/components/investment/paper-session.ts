import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store'
import { subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import type {
  ConversationPortfolio,
  ConversationSnapshot
} from '../../../../shared/portfolio/conversation'
import type {
  DesktopPortfolio,
  PaperEntry,
  PortfolioReply,
  PortfolioRequest,
  PortfolioTarget
} from '../../../../shared/portfolio/desktop'
import { inPortfolioSplit } from './ConversationHolding'
import type { InvestmentModel } from './investment-context'
import { workspaceKey } from './investment-state'

export type PaperPane = { api: DesktopPortfolio; paneTabId: string }
export type PaperSession = {
  source: ConversationPortfolio
  review: (entry: PaperEntry) => void
  read: () => void
}
export type PaperState = { session: PaperSession; busy: boolean } | 'opening' | 'unavailable'

export function splitTarget(model: InvestmentModel, paneTabId: string, sessionId: string) {
  const { workspace, host, owner, viewer, kind, instance } = model.scope
  const chat = useAppStore
    .getState()
    .unifiedTabsByWorktree[workspace]?.find(
      (tab) => tab.entityId === sessionId && tab.contentType === 'agent-session'
    )
  if (
    host !== 'local' ||
    !chat?.agentSessionAgent ||
    (kind === 'bot' && sessionId !== model.scope.agent?.chatSessionId)
  ) {
    return null
  }
  const target: PortfolioTarget = {
    paneTabId,
    sessionTabId: chat.id,
    agent: chat.agentSessionAgent,
    sessionId,
    viewer,
    kind,
    owner,
    instance,
    workspace
  }
  return target
}

export function openPaperSession(
  model: InvestmentModel,
  { api, paneTabId }: PaperPane,
  sessionId: string,
  update: (state: PaperState) => void
) {
  const target = splitTarget(model, paneTabId, sessionId)
  if (!target) {
    update('unavailable')
    return () => {}
  }
  const lifetime = new AbortController()
  const { signal } = lifetime
  const binding = { ...target, signal, current: { ...target, host: 'local' as const } }
  const listeners = new Set<() => void>()
  const stops: (() => void)[] = []
  const attempt = createNonSecureContextUuid()
  let opening = false
  let grantId: string | undefined
  let snapshot: ConversationSnapshot | null = null
  let session: PaperSession | undefined
  let busy = false

  function release(id: string) {
    void api.request({ action: 'close', grantId: id }).catch(() => {})
  }
  function close() {
    if (signal.aborted) {
      return
    }
    lifetime.abort()
    snapshot = null
    for (const stop of stops) {
      stop()
    }
    if (grantId) {
      release(grantId)
    } else if (opening) {
      void api.cancelPending(attempt).catch(() => {})
    }
    listeners.forEach((notify) => notify())
    listeners.clear()
    update('unavailable')
  }
  function valid() {
    return !signal.aborted && !document.hidden && inPortfolioSplit(model, binding, sessionId)
  }
  function verify() {
    if (!valid()) {
      close()
    }
  }
  function publish(reply: PortfolioReply) {
    const { view, outcome, proposal } = reply
    const current = view.scope
    if (
      !valid() ||
      workspaceKey(current) !== workspaceKey(model.scope) ||
      current.sessionId !== sessionId ||
      current.mode !== 'paper' ||
      current.origin !== 'conversation' ||
      current.accountId !== null ||
      current.sourceId !== 'local-entry' ||
      current.grantId !== grantId
    ) {
      close()
      return
    }
    const id = current.grantId
    const next: ConversationSnapshot = {
      view,
      outcome,
      proposal: proposal && {
        sequence: proposal.sequence,
        statement: proposal.statement,
        decide(action) {
          if (snapshot === next && !busy) {
            void send({ action, grantId: id, reviewId: proposal.reviewId })
          }
        }
      }
    }
    snapshot = next
    session ??= {
      source: {
        current,
        paneTabId,
        sessionTabId: binding.sessionTabId,
        agent: binding.agent,
        signal,
        getSnapshot: () => snapshot,
        subscribe(notify) {
          listeners.add(notify)
          return () => {
            listeners.delete(notify)
          }
        },
        close
      },
      review(entry) {
        if (snapshot && !snapshot.proposal) {
          void send({
            action: 'review',
            grantId: id,
            revision: snapshot.view.head?.revision ?? 0,
            entry
          })
        }
      },
      read() {
        void send({ action: 'read', grantId: id })
      }
    }
    busy = false
    update({ session, busy })
    listeners.forEach((notify) => notify())
  }
  async function send(command: PortfolioRequest) {
    if (busy || signal.aborted) {
      return
    }
    if (!valid()) {
      close()
      return
    }
    busy = true
    if (session) {
      update({ session, busy })
    }
    try {
      opening = command.action === 'open'
      const reply = await api.request(command, opening ? attempt : undefined)
      opening = false
      if (!reply) {
        close()
        return
      }
      if (command.action === 'open') {
        grantId = reply.view.scope.grantId
        if (signal.aborted) {
          release(reply.view.scope.grantId)
          return
        }
      }
      publish(reply)
    } catch {
      close()
    }
  }
  update('opening')
  stops.push(
    useAppStore.subscribe(verify),
    subscribeToBotChanges(verify),
    subscribeToBotGroupChanges(verify)
  )
  document.addEventListener('visibilitychange', verify, { signal })
  window.addEventListener('pagehide', close, { signal })
  stops.push(
    api.onRevoked((id, pending) => {
      if (grantId === id || (!grantId && pending === attempt)) {
        close()
      }
    })
  )
  void send({ action: 'open', target })
  return close
}
