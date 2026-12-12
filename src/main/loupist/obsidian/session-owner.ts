import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import type { ObsidianHost } from './obsidian-tool'
import type { ObsidianScope, ResolveSessionObsidian } from './session'
import { desktopOwnerCheck } from './desktop-issuer'
import { createObsidianSessionLifetime } from './session-lifetime'
import { requireVault, type VaultRoute } from './vault'

// Supplied only by the main-process owner of a dedicated authenticated transport.
export type ObsidianLaunchAuthority = Readonly<{
  offer: SessionMcpTools
  scope: ObsidianScope
  spawnToken: string
  name: string
  server: McpServer
  store: RuntimeStore
  sessionEnded: AbortSignal
  instanceChanged: AbortSignal
  workspaceChanged: AbortSignal
  confirm: ObsidianHost['confirm']
  // Null means ownership lost. Stable frozen routes share a source ID across aliases.
  current(): readonly VaultRoute[] | null
  // Publish synchronously on grant, source, alias, or ownership changes.
  onChange(listener: () => void): () => void
}>

const claimed = new WeakSet<McpServer>()

export function bindObsidianOwner(
  owner: ObsidianLaunchAuthority,
  scope: ObsidianScope,
  delivered: ReadonlySet<string>,
  launch: Parameters<ResolveSessionObsidian>[2]
) {
  const expected = owner.scope
  if (
    claimed.has(owner.server) ||
    owner.server.server.transport !== undefined ||
    owner.offer !== launch.offer ||
    owner.spawnToken !== launch.spawnToken ||
    expected.sessionId !== scope.sessionId ||
    expected.provider !== scope.provider ||
    expected.hostId !== scope.hostId ||
    expected.stateDirectory !== scope.stateDirectory ||
    expected.workspaceId !== scope.workspaceId ||
    expected.fence !== scope.fence ||
    !delivered.has(owner.name) ||
    (!owner.offer.hostNames.has(owner.name) && !desktopOwnerCheck(owner)?.()) ||
    owner.offer.botId !== null ||
    !Object.isFrozen(owner) ||
    !Object.isFrozen(expected)
  ) {
    return null
  }
  claimed.add(owner.server)
  const closed = new AbortController()
  const grants: { scope: typeof scope; route: VaultRoute }[] = []
  const original = new Map<string, VaultRoute>()
  const lifetime = createObsidianSessionLifetime(
    scope,
    {
      sessionEnded: AbortSignal.any([launch.ended, owner.sessionEnded]),
      workspaceChanged: owner.workspaceChanged,
      instanceChanged: AbortSignal.any([owner.instanceChanged, closed.signal])
    },
    () => grants
  )

  const initial = owner.current()
  if (lifetime.signal.aborted || !initial) {
    return null
  }
  const groups = new Map<string, VaultRoute[]>()
  for (const route of initial) {
    requireVault(
      Object.isFrozen(route) &&
        route.source &&
        route.id &&
        route.id.length <= 128 &&
        !original.has(route.id) &&
        ((route.kind === 'local' && !route.allowCreate) ||
          (route.kind === 'mcp' && route.server !== owner.name && delivered.has(route.server))),
      'unavailable'
    )
    original.set(route.id, route)
    const aliases = groups.get(route.source) ?? []
    aliases.push(route)
    groups.set(route.source, aliases)
  }
  for (const [source, aliases] of groups) {
    const signal = lifetime.sourceSignal(
      source,
      lifetime.signal,
      AbortSignal.any(aliases.map((route) => route.signal))
    )
    for (const route of aliases) {
      grants.push({ scope, route: Object.freeze({ ...route, signal }) })
    }
  }

  // Changing one alias invalidates the entire prior selection, even if another alias survives.
  function refresh() {
    try {
      const current = owner.current()
      if (!current) {
        closed.abort()
        return
      }
      const seen = new Set<string>()
      const changed = new Set<string>()
      for (const item of current) {
        const prior = original.get(item.id)
        if (prior !== item || seen.has(item.id)) {
          changed.add(item.source)
          if (prior) {
            changed.add(prior.source)
          }
        }
        seen.add(item.id)
      }
      for (const { route } of grants) {
        if (!seen.has(route.id) || changed.has(route.source)) {
          lifetime.disconnect(route)
        }
      }
    } catch {
      closed.abort()
    }
  }

  const protocol = owner.server.server
  const prior = protocol.onclose
  const onclose = () => {
    closed.abort()
    prior?.call(protocol)
  }
  const unsubscribe = owner.onChange(refresh)
  if (lifetime.signal.aborted) {
    unsubscribe()
    return null
  }
  protocol.onclose = onclose
  lifetime.signal.addEventListener(
    'abort',
    () => {
      if (protocol.onclose === onclose) {
        protocol.onclose = prior
      }
      unsubscribe()
    },
    { once: true }
  )
  refresh()
  return {
    signal: lifetime.signal,
    name: owner.name,
    server: owner.server,
    store: owner.store,
    confirm: owner.confirm.bind(owner),
    disconnect: lifetime.disconnect,
    verifiedGrants() {
      refresh()
      return lifetime.verifiedGrants()
    }
  }
}
