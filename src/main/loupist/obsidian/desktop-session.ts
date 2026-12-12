import { join, resolve } from 'node:path'
import { agentSessionLeaseAdmitsWriter } from '../../../shared/agent-session/lifecycle/leases/agent-session-lease-adjudication'
import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import {
  foldDarwinPrivateTmp,
  normalizeRuntimePathForLocalPlatform
} from '../../../shared/file-access/cross-platform-path'
import { resolveQualifiedFolderWorkspaceResult } from '../../../shared/folder-workspaces/folder-workspace-execution-host'
import type { ProjectGroup } from '../../../shared/project/groups/project-group-types'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import type { DesktopLaunch } from './desktop-launch'
import { requireVault } from './vault'

export type DesktopOwner = {
  store: RuntimeStore
  identity: () => {
    profileId: string
    profileCreatedAt: number
    tabId: string
    stateDirectory: string
  } | null
  verifyProfile: () => Promise<boolean>
  projectOwner: (projectId: string) => string | null
  botsGroup: (group: ProjectGroup) => boolean
  watch: (check: () => void, close: () => void) => () => void
  approve: (details: string, signal: AbortSignal) => Promise<boolean>
}

function selection(launch: DesktopLaunch, owner: DesktopOwner) {
  const {
    context: { deps, store },
    record: { sessionId },
    spawnToken
  } = launch
  const identity = owner.identity()
  const data = owner.store
  requireVault(
    identity &&
      identity.profileId &&
      Number.isFinite(identity.profileCreatedAt) &&
      identity.tabId &&
      !/[/\\\p{Cc}\p{Cf}]/u.test(identity.profileId) &&
      !['.', '..'].includes(identity.profileId) &&
      identity.stateDirectory === deps.stateDirectory &&
      deps.hostId === 'local' &&
      store.hostId === 'local' &&
      data.getProfileStorageDirectory?.() ===
        join(deps.stateDirectory, 'profiles', identity.profileId) &&
      !data.getSettings().activeRuntimeEnvironmentId &&
      !launch.ended.aborted &&
      launch.current() &&
      !store.readOnly &&
      !store.isSessionUnreadable(sessionId) &&
      !store.isSessionExplicitlyClosed(sessionId) &&
      !sessionId.startsWith('bot-group-') &&
      deps.sessionMembershipCurrent?.(sessionId) === true &&
      deps.readOnlySession?.(sessionId) === null
  )
  const record = store.requireWritableRecord(sessionId)
  const { lease, location } = record
  const key = parseWorkspaceKey(location.workspaceId)
  requireVault(
    record.sessionId === sessionId &&
      agentSessionLeaseAdmitsWriter(lease) &&
      lease.ownerProcess?.spawnToken === spawnToken &&
      lease.ownerProcess.hostId === 'local' &&
      location.workspaceKind === 'folder' &&
      isNativeLocalLocation(location) &&
      key?.type === 'folder' &&
      deps.isBotHome?.(location.workspaceId) === false
  )
  const pathKey = (path: string) =>
    foldDarwinPrivateTmp(
      normalizeRuntimePathForLocalPlatform(resolve(path), process.platform),
      process.platform
    )
  const directoryKey = pathKey(launch.directory)
  const groups = data.getProjectGroups?.()
  const folders = data.getFolderWorkspaces?.()
  requireVault(
    groups &&
      folders &&
      folders.filter((row) => row.id === key.folderWorkspaceId).length === 1 &&
      folders.filter((row) => pathKey(row.folderPath) === directoryKey).length === 1
  )
  const repos = data.getRepos()
  const resolved = resolveQualifiedFolderWorkspaceResult(
    { folderWorkspaces: folders, projectGroups: groups, repos },
    key.folderWorkspaceId,
    'local'
  )
  requireVault(
    resolved.kind === 'selected' &&
      resolved.value.hostId === 'local' &&
      !resolved.value.connectionId
  )
  const row = resolved.value.workspace
  const matches = groups.filter((group) => group.id === row.projectGroupId)
  const group = matches[0]
  const projects = data.getProjects?.()
  const indexed = data.getFolderWorkspace?.(row.id)
  const project = projects?.find((item) => item.id === row.projectId)
  const setups = data
    .getProjectHostSetups?.()
    .filter((item) => item.hostId === 'local' && item.projectId === row.projectId)
  const setup = setups?.[0]
  const repo = repos.find((item) => item.id === setup?.repoId)
  requireVault(
    row.folderPath === launch.directory &&
      (record.launchDirectory === undefined || record.launchDirectory === launch.directory) &&
      row.creatorProvenance?.kind === 'host' &&
      row.localProjectBinding &&
      indexed?.id === row.id &&
      indexed.createdAt === row.createdAt &&
      indexed.projectId === row.projectId &&
      indexed.projectGroupId === row.projectGroupId &&
      indexed.folderPath === row.folderPath &&
      indexed.localProjectBinding === row.localProjectBinding &&
      project &&
      project.id.trim() !== '' &&
      !project.cloudTarget &&
      projects?.filter((item) => item.id === project.id).length === 1 &&
      setups?.length === 1 &&
      setup &&
      setup.setupState === 'ready' &&
      repo &&
      repo.projectGroupId === row.projectGroupId &&
      setup.path === row.folderPath &&
      repo.path === row.folderPath &&
      project.sourceRepoIds.filter((id) => id === repo.id).length === 1 &&
      !row.connectionId &&
      !row.botOwner &&
      !row.orcadRetained &&
      !row.isArchived &&
      !row.externalConversations?.length &&
      data.getBots?.().every((bot) => bot.folderWorkspaceId !== row.id) &&
      matches.length === 1 &&
      !group.connectionId &&
      (group.executionHostId ?? 'local') === 'local' &&
      !owner.botsGroup(group)
  )
  const evidence = owner.projectOwner(project.id)
  requireVault(typeof evidence === 'string' && evidence.length > 0)
  const fields = [
    sessionId,
    identity.tabId,
    identity.profileId,
    location.workspaceId,
    project.id,
    project.displayName,
    setup.id,
    repo.id,
    row.folderPath
  ]
  requireVault(fields.every((field) => field && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(field)))
  return {
    directory: row.folderPath,
    details: [
      `Profile ${identity.profileId}`,
      `Project ${project.displayName} (${project.id})`,
      `Chat ${sessionId} · ${record.provider}`,
      `Workspace ${location.workspaceId}`,
      row.folderPath
    ].join('\n'),
    key: JSON.stringify([
      fields,
      evidence,
      identity.profileCreatedAt,
      record.createdAt,
      record.provider,
      lease.runtimeFence,
      lease.ownerProcess,
      record.accountHome,
      row.createdAt,
      row.projectId,
      row.localProjectBinding,
      setup.createdAt,
      repo.addedAt,
      project.configUpdatedAt,
      group.id,
      group.createdAt,
      project.createdAt,
      project.updatedAt
    ])
  }
}

export function watchDesktopSession(
  launch: DesktopLaunch,
  owner: DesktopOwner,
  cancelled: AbortSignal
) {
  const stop = new AbortController()
  const signal = AbortSignal.any([launch.ended, cancelled, stop.signal])
  const close = () => stop.abort()
  requireVault(!signal.aborted)
  const initial = selection(launch, owner)
  function current() {
    try {
      if (!signal.aborted && selection(launch, owner).key === initial.key) {
        return true
      }
    } catch {
      // Missing authority permanently retires this grant.
    }
    close()
    return false
  }
  const cleanup = owner.watch(current, close)
  if (signal.aborted) {
    cleanup()
  } else {
    signal.addEventListener('abort', cleanup, { once: true })
  }
  requireVault(current())
  return { directory: initial.directory, details: initial.details, signal, close, current }
}
