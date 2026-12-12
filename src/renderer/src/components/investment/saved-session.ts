import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { SavedReply, SavedRequest } from '../../../../shared/portfolio/saved'
import { useAppStore } from '@/store'
import { subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import { inPortfolioSplit } from './ConversationHolding'
import type { InvestmentModel } from './investment-context'
import { workspaceKey } from './investment-state'
import { splitTarget, type PaperPane } from './paper-session'
import type { PortfolioReport } from './portfolio-input'

export type SavedState =
  | 'opening'
  | 'unavailable'
  | {
      source: PortfolioReport & { paneTabId: string }
      reply: SavedReply
      busy: boolean
      committed: boolean
      send: (command: SavedRequest) => void
    }

export function openSavedSession(
  model: InvestmentModel,
  { api, paneTabId }: PaperPane,
  sessionId: string,
  update: (state: SavedState) => void
) {
  const target = splitTarget(model, paneTabId, sessionId)
  if (!target) {
    update('unavailable')
    return () => {}
  }
  const attempt = createNonSecureContextUuid()
  const lifetime = new AbortController()
  const { signal } = lifetime
  const binding = { ...target, signal, current: { ...target, host: 'local' as const } }
  let live: Exclude<SavedState, string> | undefined
  let busy = false
  const cleanup: (() => void)[] = []
  function close() {
    if (signal.aborted) {
      return
    }
    lifetime.abort()
    for (const stop of cleanup) {
      stop()
    }
    const grantId = live?.source.current.grantId
    live = undefined
    if (grantId) {
      void api.saved({ action: 'close', grantId }).catch(() => {})
    } else {
      void api.cancelPending(attempt).catch(() => {})
    }
    update('unavailable')
  }
  const valid = () =>
    !signal.aborted && !document.hidden && inPortfolioSplit(model, binding, sessionId)
  function verify() {
    if (!valid()) {
      close()
    }
  }
  async function send(command: SavedRequest) {
    if (busy || signal.aborted) {
      return
    }
    busy = true
    if (live) {
      update({ ...live, busy, committed: false })
    }
    try {
      if (!valid()) {
        close()
        return
      }
      const reply = await api.saved(command, command.action === 'open' ? attempt : undefined)
      const current = reply?.view.scope
      if (
        !reply ||
        !current ||
        !valid() ||
        current.sessionId !== sessionId ||
        workspaceKey(current) !== workspaceKey(model.scope) ||
        current.sourceId !== 'saved-manual' ||
        current.origin !== 'conversation' ||
        current.mode !== 'live' ||
        current.accountId !== null ||
        (live && current.grantId !== live.source.current.grantId)
      ) {
        close()
        return
      }
      busy = false
      live = {
        source: {
          paneTabId,
          current,
          signal,
          agent: binding.agent,
          view: reply.view,
          sourceLabel: ''
        },
        reply,
        busy,
        committed: command.action === 'confirm',
        send: (next) => {
          if (live?.reply === reply) {
            void send(next)
          }
        }
      }
      update(live)
    } catch {
      close()
    }
  }
  update('opening')
  cleanup.push(
    useAppStore.subscribe(verify),
    subscribeToBotChanges(verify),
    subscribeToBotGroupChanges(verify)
  )
  cleanup.push(
    api.onRevoked((id, opening) => {
      if (live ? live.source.current.grantId === id : opening === attempt) {
        close()
      }
    })
  )
  document.addEventListener('visibilitychange', verify, { signal })
  window.addEventListener('pagehide', close, { signal })
  void send({ action: 'open', target })
  return close
}
