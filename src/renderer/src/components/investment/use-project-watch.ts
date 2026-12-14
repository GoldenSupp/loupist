import { useCallback, useSyncExternalStore } from 'react'
import { workspaceKey, type InvestmentScope } from './investment-state'
import { openWatchSession, type WatchState } from './watch-session'

// Main allows one assets lease per renderer. The tree, strip and editor share it.
type Subscription = {
  state: WatchState
  listeners: Set<() => void>
  close: () => void
}
const subscriptions = new Map<string, Subscription>()

export function useProjectWatch(scope: InvestmentScope) {
  const api = scope.host === 'local' && scope.kind === 'project' ? window.api?.assets : undefined
  const key = workspaceKey(scope)
  const workspace = scope.workspace
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!api) {
        return () => {}
      }
      let subscription = subscriptions.get(key)
      if (!subscription) {
        const entry: Subscription = { state: 'opening', listeners: new Set(), close: () => {} }
        entry.close = openWatchSession(
          api,
          { workspace },
          () => true,
          () => () => {},
          (state) => {
            entry.state = state
            entry.listeners.forEach((listener) => listener())
          }
        )
        subscriptions.set(key, entry)
        subscription = entry
      }
      subscription.listeners.add(notify)
      return () => {
        subscription.listeners.delete(notify)
        if (!subscription.listeners.size) {
          subscriptions.delete(key)
          subscription.close()
        }
      }
    },
    [api, key, workspace]
  )
  return useSyncExternalStore(subscribe, () =>
    api ? (subscriptions.get(key)?.state ?? 'opening') : null
  )
}
