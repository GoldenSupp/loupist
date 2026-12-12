import { resolve } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionLeaseAdmitsWriter } from '../../../shared/agent-session/lifecycle/leases/agent-session-lease-adjudication'
import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import { isWithinRootsAsync } from '../../filesystem/local-file-io/filesystem-path-containment'
import type { StructuredAgentAdapterContext } from '../../runtime/agent-session/installation/structured-agent-runtime-registration-types'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { assertWslBridgePathOnline } from '../../wsl/host-lifecycle/wsl-bridge-offline'
import { realpathAcrossWslDriveMount } from '../../wsl/filesystem/wsl-unc-drive-fs-path'
import { registerObsidianTool, type ObsidianHost } from './obsidian-tool'
import { pinLocalFolder, requireVault, type VaultRoute } from './vault'

type Scope = Readonly<{
  hostId: string
  stateDirectory: string
  sessionId: string
  workspaceId: string
  provider: string
  fence: number
}>

// Main process only. A dedicated authenticated server and grant objects belong to one launch.
export type ResolveSessionObsidian = (
  scope: Scope,
  delivered: readonly string[]
) => Promise<{
  scope: Scope
  name: string
  server: Pick<McpServer, 'registerTool'>
  signal: AbortSignal
  // Reverify owner, source selection, server identity and vault scope on each read.
  verifiedGrants(): readonly Readonly<{ scope: Scope; route: VaultRoute }>[]
  disconnect?: ObsidianHost['disconnect']
  store?: RuntimeStore
  confirm?: ObsidianHost['confirm']
} | null>

async function allowedFolder(store: RuntimeStore, directory: string) {
  const { getAllowedRoots } = await import('../../ipc/filesystem/access/filesystem-allowed-roots')
  if (await isWithinRootsAsync(directory, await getAllowedRoots(store))) {
    return true
  }
  const { isRegisteredWorktreePathAsync, ensureAuthorizedRootsCache } =
    await import('../../ipc/worktrees/removal/registered-worktree-roots-cache')
  if (await isRegisteredWorktreePathAsync(directory, store)) {
    return true
  }
  await ensureAuthorizedRootsCache(store)
  return isRegisteredWorktreePathAsync(directory, store)
}

export async function authorizeObsidianFolder(store: RuntimeStore, selected: string) {
  requireVault(resolve(selected) === selected && !/^[\\/]{2}/.test(selected), 'unavailable')
  assertWslBridgePathOnline(selected)
  requireVault(await allowedFolder(store, selected), 'unavailable')
  const canonical = resolve(await realpathAcrossWslDriveMount(selected))
  requireVault(canonical === selected, 'unavailable')
  const folder = await pinLocalFolder(canonical)
  requireVault(await allowedFolder(store, canonical), 'unavailable')
  return folder
}

const registered = new WeakSet<object>()

export async function bindObsidianSession(
  { deps, store }: Pick<StructuredAgentAdapterContext, 'deps' | 'store'>,
  record: AgentSessionRecord,
  spawnToken: string,
  names: ReadonlySet<string>,
  stillDelivered: () => boolean
): Promise<'registered' | 'unavailable'> {
  try {
    const { sessionId, provider, location } = record
    const { workspaceId, workspaceKind } = location
    const { hostId, stateDirectory, resolveSessionObsidian, launchTools } = deps
    if (
      !names.size ||
      !resolveSessionObsidian ||
      !launchTools?.hostChanges ||
      !launchTools.verifyHostServers ||
      !spawnToken ||
      !hostId ||
      !stateDirectory
    ) {
      return 'unavailable'
    }
    const scope = Object.freeze({
      hostId,
      stateDirectory,
      sessionId,
      workspaceId,
      provider,
      fence: record.lease.runtimeFence
    })

    function check(live: boolean) {
      const current = store.requireWritableRecord(sessionId)
      const { lease } = current
      requireVault(
        store.hostId === scope.hostId &&
          !store.readOnly &&
          !store.isSessionUnreadable(sessionId) &&
          !sessionId.startsWith('bot-group-') &&
          !deps.isBotHome?.(workspaceId) &&
          !deps.readOnlySession?.(sessionId) &&
          deps.sessionMembershipCurrent?.(sessionId) !== false &&
          current.sessionId === sessionId &&
          lease.sessionId === sessionId &&
          current.provider === provider &&
          current.location.workspaceId === workspaceId &&
          current.location.workspaceKind === workspaceKind &&
          isNativeLocalLocation(current.location) &&
          lease.runtimeFence === scope.fence &&
          !lease.unreconciled &&
          deps.stateDirectory === scope.stateDirectory &&
          deps.hostId === scope.hostId &&
          stillDelivered() &&
          ((!live && lease.claimStatus === 'reserved' && lease.reservedSpawnToken === spawnToken) ||
            (agentSessionLeaseAdmitsWriter(lease) &&
              lease.ownerProcess?.spawnToken === spawnToken &&
              lease.ownerProcess.hostId === hostId)),
        'unavailable'
      )
    }
    check(false)
    const binding = await resolveSessionObsidian(scope, [...names])
    check(false)
    if (
      !binding ||
      binding.scope !== scope ||
      !names.has(binding.name) ||
      binding.signal.aborted ||
      registered.has(binding.server)
    ) {
      return 'unavailable'
    }
    const { signal, name, server } = binding

    const routes = () => {
      check(true)
      requireVault(!signal.aborted, 'revoked')
      const grants = binding.verifiedGrants()
      requireVault(grants, 'unavailable')
      return grants.map((grant) => {
        const { route } = grant
        requireVault(grant.scope === scope && Object.isFrozen(route), 'unavailable')
        if (route.kind === 'mcp') {
          requireVault(
            route.server !== name &&
              names.has(route.server) &&
              typeof route.client?.listTools === 'function' &&
              typeof route.client.callTool === 'function',
            'unavailable'
          )
        } else {
          requireVault(binding.store, 'unavailable')
        }
        return route
      })
    }

    const registration = registerObsidianTool(server, {
      signal,
      routes,
      disconnect: (route) => binding.disconnect?.(route),
      async authorize(route) {
        const required = [name]
        for (const item of route ? [route] : routes()) {
          if (item.kind === 'mcp' && !item.signal.aborted) {
            required.push(item.server)
          }
        }
        const changes = await launchTools.hostChanges?.(sessionId)
        requireVault(
          changes &&
            required.every((serverName) => !changes.has(serverName)) &&
            (await launchTools.verifyHostServers?.(sessionId, spawnToken, required)) === true,
          'unavailable'
        )
        if (!route) {
          return
        }
        requireVault(routes().includes(route) && !route.signal.aborted, 'revoked')
        if (route.kind !== 'mcp') {
          requireVault(binding.store, 'unavailable')
          const folder = await authorizeObsidianFolder(binding.store, route.directory)
          requireVault(folder.identity === route.identity, 'folder_changed')
        }
      },
      async confirm(route, request, cancelled) {
        requireVault(binding.confirm, 'unavailable')
        return binding.confirm(route, request, cancelled)
      }
    })
    registered.add(server)
    signal.addEventListener('abort', () => registration.remove(), { once: true })
    return 'registered'
  } catch {
    return 'unavailable'
  }
}
