import { resolve } from 'node:path'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionLeaseAdmitsWriter } from '../../../shared/agent-session/lifecycle/leases/agent-session-lease-adjudication'
import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import { isWithinRootsAsync } from '../../filesystem/local-file-io/filesystem-path-containment'
import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import type { StructuredAgentAdapterContext } from '../../runtime/agent-session/installation/structured-agent-runtime-registration-types'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { assertWslBridgePathOnline } from '../../wsl/host-lifecycle/wsl-bridge-offline'
import { realpathAcrossWslDriveMount } from '../../wsl/filesystem/wsl-unc-drive-fs-path'
import { desktopOwnerCheck } from './desktop-issuer'
import { registerObsidianTool } from './obsidian-tool'
import { bindObsidianOwner, type ObsidianLaunchAuthority } from './session-owner'
import { pinLocalFolder, requireVault } from './vault'

export type ObsidianScope = Readonly<{
  hostId: string
  stateDirectory: string
  sessionId: string
  workspaceId: string
  provider: string
  fence: number
}>

// Main process only. A dedicated authenticated server and grant objects belong to one launch.
export type ResolveSessionObsidian = (
  scope: ObsidianScope,
  delivered: readonly string[],
  launch: Readonly<{ offer: SessionMcpTools; spawnToken: string; ended: AbortSignal }>
) => Promise<ObsidianLaunchAuthority | null>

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

export type ObsidianSessionContext = {
  deps: Pick<
    StructuredAgentAdapterContext['deps'],
    | 'hostId'
    | 'stateDirectory'
    | 'resolveSessionObsidian'
    | 'resolveSessionToolServers'
    | 'launchTools'
    | 'isBotHome'
    | 'readOnlySession'
    | 'sessionMembershipCurrent'
  >
  store: Pick<
    StructuredAgentAdapterContext['store'],
    | 'hostId'
    | 'readOnly'
    | 'isSessionUnreadable'
    | 'requireWritableRecord'
    | 'isSessionExplicitlyClosed'
    | 'onRecordsChanged'
  >
}

export async function bindObsidianSession(
  { deps, store }: ObsidianSessionContext,
  record: AgentSessionRecord,
  {
    spawnToken,
    names,
    stillDelivered,
    replaced,
    offer,
    resolveSessionObsidian
  }: {
    spawnToken: string
    names: ReadonlySet<string>
    stillDelivered: () => boolean
    replaced: AbortSignal
    offer: SessionMcpTools
    resolveSessionObsidian: ResolveSessionObsidian
  }
): Promise<'registered' | 'unavailable'> {
  const retired = new AbortController()
  const ended = AbortSignal.any([retired.signal, replaced])
  let installed = false
  try {
    const { sessionId, provider, location } = record
    const { workspaceId, workspaceKind } = location
    const { hostId, stateDirectory, launchTools } = deps
    if (
      !names.size ||
      !launchTools?.hostChanges ||
      !launchTools.verifyHostServers ||
      !spawnToken ||
      !hostId ||
      !stateDirectory
    ) {
      return 'unavailable'
    }
    const { hostChanges, verifyHostServers } = launchTools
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
        !ended.aborted &&
          !store.isSessionExplicitlyClosed(sessionId) &&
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
    const unsubscribe = store.onRecordsChanged((ids, tabsChanged) => {
      if (tabsChanged || ids.includes(sessionId)) {
        try {
          check(false)
        } catch {
          retired.abort()
        }
      }
    })
    ended.addEventListener('abort', unsubscribe, { once: true })
    const launch = Object.freeze({ offer, spawnToken, ended })
    const owner = await waitForPromiseWithSignal(
      resolveSessionObsidian(scope, [...names], launch),
      ended
    )
    check(false)
    const binding = owner && bindObsidianOwner(owner, scope, names, launch)
    if (!binding || binding.signal.aborted) {
      return 'unavailable'
    }
    const { name, server } = binding
    const signal = binding.signal
    const desktop = owner && desktopOwnerCheck(owner)
    const verify = async (required: string[]) => {
      try {
        const changes = await waitForPromiseWithSignal(hostChanges(sessionId), signal)
        requireVault(
          !signal.aborted &&
            changes &&
            required.every((serverName) => !changes.has(serverName)) &&
            (desktop
              ? required.length === 1 && required[0] === name && desktop()
              : (await waitForPromiseWithSignal(
                  verifyHostServers(sessionId, spawnToken, required),
                  signal
                )) === true) &&
            !signal.aborted,
          'unavailable'
        )
      } catch (error) {
        retired.abort()
        throw error
      }
    }
    await verify([name])
    check(false)
    requireVault(!signal.aborted, 'unavailable')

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
        }
        return route
      })
    }

    const registration = registerObsidianTool(server, {
      signal,
      routes,
      disconnect: binding.disconnect,
      async authorize(route) {
        const required = [name]
        for (const item of route ? [route] : routes()) {
          if (item.kind === 'mcp' && !item.signal.aborted) {
            required.push(item.server)
          }
        }
        await verify(required)
        if (!route) {
          return
        }
        requireVault(routes().includes(route) && !route.signal.aborted, 'revoked')
        if (route.kind !== 'mcp') {
          const folder = await authorizeObsidianFolder(binding.store, route.directory)
          requireVault(folder.identity === route.identity, 'folder_changed')
        }
      },
      confirm: binding.confirm
    })
    if (signal.aborted) {
      registration.remove()
      return 'unavailable'
    }
    signal.addEventListener(
      'abort',
      () => {
        retired.abort()
        registration.remove()
      },
      { once: true }
    )
    installed = true
    return 'registered'
  } catch {
    return 'unavailable'
  } finally {
    if (!installed) {
      retired.abort()
    }
  }
}
