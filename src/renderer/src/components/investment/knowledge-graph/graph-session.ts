import { useAppStore } from '@/store'
import { subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import type { DesktopGraph, PublishedView } from '../../../../../shared/knowledge-graph'
import { splitTarget } from '../paper-session'
import { inPortfolioSplit } from '../ConversationHolding'
import type { InvestmentModel } from '../investment-context'
import { workspaceKey } from '../investment-state'
import type { GraphInput } from './input'

export type GraphState = 'pending' | 'unavailable' | 'empty' | GraphInput

export function graphRoute(
  model: InvestmentModel,
  paneTabId: string,
  view: PublishedView,
  sessionId: string,
  signal: AbortSignal
) {
  const target = splitTarget(model, paneTabId, sessionId)
  if (!target || !model.current?.[view].enabled) {
    return null
  }
  const binding = { ...target, signal, current: { ...target, host: 'local' as const } }
  const current = () =>
    !signal.aborted && !document.hidden && inPortfolioSplit(model, binding, sessionId, view)
  return current() ? { target, current } : null
}

export function readPublishedGraph(
  api: DesktopGraph,
  model: InvestmentModel,
  paneTabId: string,
  view: PublishedView,
  sessionId: string,
  lifetime: AbortController,
  update: (state: GraphState) => void
) {
  const { signal } = lifetime
  const route = graphRoute(model, paneTabId, view, sessionId, signal)
  const cleanups: (() => void)[] = []
  function close() {
    if (!signal.aborted) {
      lifetime.abort()
      update('unavailable')
    }
  }
  function check() {
    if (!route?.current()) {
      close()
    }
  }
  if (!route) {
    close()
    return
  }
  signal.addEventListener(
    'abort',
    () => {
      for (const stop of cleanups.splice(0)) {
        stop()
      }
    },
    { once: true }
  )
  try {
    document.addEventListener('visibilitychange', check, { signal })
    window.addEventListener('pagehide', close, { signal })
    cleanups.push(
      useAppStore.subscribe(check),
      subscribeToBotChanges(check),
      subscribeToBotGroupChanges(check)
    )
    const cancel = api.subscribe(route.target, view, (packet) => {
      if (signal.aborted) {
        return
      }
      if (
        !packet ||
        !route.current() ||
        packet.current.view !== view ||
        packet.current.sessionId !== sessionId ||
        workspaceKey(packet.current) !== workspaceKey(model.scope) ||
        packet.snapshot.schemaVersion !== 1 ||
        packet.snapshot.revision !== packet.revision ||
        packet.snapshot.scope.view !== view ||
        packet.snapshot.scope.sessionId !== sessionId ||
        packet.snapshot.scope.epoch !== packet.current.epoch ||
        workspaceKey(packet.snapshot.scope) !== workspaceKey(model.scope)
      ) {
        close()
        return
      }
      update(packet.snapshot.nodes.length ? { ...packet, signal } : 'empty')
    })
    if (signal.aborted) {
      cancel()
    } else {
      cleanups.push(cancel)
      check()
    }
  } catch {
    close()
  }
}
