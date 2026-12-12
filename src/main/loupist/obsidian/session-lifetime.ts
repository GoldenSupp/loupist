import type { ResolveSessionObsidian } from './session'
import { requireVault, type VaultRoute } from './vault'

type Binding = NonNullable<Awaited<ReturnType<ResolveSessionObsidian>>>
type OwnerLifetime = {
  sessionEnded: AbortSignal
  workspaceChanged: AbortSignal
  instanceChanged: AbortSignal
}

// One lifetime per resolver invocation. All routes for one selected source share its signal.
export function createObsidianSessionLifetime(
  scope: Binding['scope'],
  owner: OwnerLifetime,
  verify: Binding['verifiedGrants']
) {
  const signal = AbortSignal.any([
    owner.sessionEnded,
    owner.workspaceChanged,
    owner.instanceChanged
  ])
  const sources = new Map<string, { signal: AbortSignal; stop: AbortController }>()

  function sourceSignal(source: string, removed: AbortSignal, disconnected: AbortSignal) {
    requireVault(!signal.aborted && source && !sources.has(source), 'unavailable')
    const stop = new AbortController()
    const active = AbortSignal.any([signal, removed, disconnected, stop.signal])
    sources.set(source, { signal: active, stop })
    return active
  }

  function disconnect(route: VaultRoute) {
    const current = sources.get(route.source)
    if (current && current.signal === route.signal) {
      current.stop.abort()
    }
  }

  function verifiedGrants() {
    if (signal.aborted) {
      return []
    }
    const grants = verify()
    const missing = new Set(sources.values())
    for (const grant of grants) {
      const { route } = grant
      const source = sources.get(route.source)
      requireVault(
        grant.scope === scope &&
          Object.isFrozen(route) &&
          (route.kind === 'mcp' || (route.kind === 'local' && !route.allowCreate)) &&
          source &&
          source.signal === route.signal,
        'unavailable'
      )
      missing.delete(source)
    }
    // A source missing from an authoritative snapshot cannot regain prior consent.
    for (const source of missing) {
      source.stop.abort()
    }
    return grants.filter(({ route }) => !route.signal.aborted)
  }

  return { scope, signal, sourceSignal, verifiedGrants, disconnect }
}
