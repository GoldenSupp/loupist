import { isAbsolute, resolve } from 'node:path'
import {
  foldDarwinPrivateTmp,
  normalizeRuntimePathForLocalPlatform
} from '../../../shared/file-access/cross-platform-path'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import type { OrcaProfileAuthStatus } from '../../../shared/orca-profiles/orca-profiles'
import { isBotsProjectGroup } from '../../bots/bot-home'
import type { Store } from '../../persistence/loading-store/store'
import { digest } from './project-root-record'

function only<T>(items: T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined
}

function local(row: { connectionId?: string | null; executionHostId?: string | null }) {
  return row.connectionId == null && (row.executionHostId ?? 'local') === 'local'
}

export function localViewer(auth: OrcaProfileAuthStatus) {
  if (
    !auth.activeProfileId ||
    auth.managedGate?.blocked ||
    auth.credentialError ||
    (auth.cloud
      ? auth.state !== 'connected' || !auth.cloud.userId
      : auth.state !== 'local' && auth.state !== 'unconfigured')
  ) {
    return null
  }
  return digest([auth.activeProfileId, auth.cloud?.userId, auth.cloud?.activeOrgId])
}

// Use native path aliases only to reject ambiguous catalog rows.
function localPathKey(path: string) {
  return foldDarwinPrivateTmp(
    normalizeRuntimePathForLocalPlatform(resolve(path), process.platform),
    process.platform
  )
}

export function folderProject(store: Store, groupId: string, projectId: string, viewer: string) {
  const group = only(store.getProjectGroups().filter((g) => g.id === groupId))
  const projects = store.getProjects()
  const project = only(projects.filter((p) => p.id === projectId))
  if (
    !group?.parentPath ||
    !local(group) ||
    isBotsProjectGroup(group) ||
    !project ||
    project.cloudTarget ||
    !project.displayName.trim()
  ) {
    return null
  }
  const setups = store.getProjectHostSetups().filter((s) => s.hostId === 'local')
  const setup = only(setups.filter((s) => s.projectId === projectId))
  if (
    !setup ||
    setup.setupState !== 'ready' ||
    !local(setup) ||
    setup.runtimeOwnerEnvironmentId ||
    !setup.id ||
    !setup.repoId ||
    !setup.path ||
    !isAbsolute(setup.path) ||
    setups.some(
      (s) =>
        s !== setup &&
        (s.id === setup.id ||
          s.repoId === setup.repoId ||
          localPathKey(s.path) === localPathKey(setup.path))
    ) ||
    project.sourceRepoIds.filter((id) => id === setup.repoId).length !== 1
  ) {
    return null
  }
  const key = localPathKey(setup.path)
  if (
    projects.some(
      (p) =>
        (p !== project && p.sourceRepoIds.includes(setup.repoId)) ||
        p.members?.some(
          (member) =>
            member.repoId === setup.repoId ||
            ((member.sourceHostId ?? 'local') === 'local' &&
              member.sourcePath &&
              localPathKey(member.sourcePath) === key)
        )
    )
  ) {
    return null
  }
  const repo = only(
    store
      .getRepos()
      .filter((r) => r.id === setup.repoId || (local(r) && localPathKey(r.path) === key))
  )
  if (
    !repo ||
    repo.id !== setup.repoId ||
    !local(repo) ||
    repo.orcadRetained ||
    repo.projectGroupId !== group.id ||
    repo.path !== setup.path ||
    [group.createdAt, project.createdAt, setup.createdAt, repo.addedAt].some(
      (t) => !Number.isSafeInteger(t) || t <= 0
    ) ||
    [project.displayName, group.name, group.parentPath, repo.path].some((s) =>
      /[\p{Cc}\p{Cf}]/u.test(s)
    )
  ) {
    return null
  }
  const identity = digest([
    viewer,
    group.id,
    group.createdAt,
    group.parentGroupId,
    group.parentPath,
    project.id,
    project.createdAt,
    setup.id,
    setup.createdAt,
    setup.memberId,
    repo.id,
    repo.addedAt,
    repo.path
  ])
  return {
    identity,
    setupId: setup.id,
    projectId,
    groupId,
    name: project.displayName,
    path: repo.path,
    groupName: group.name
  }
}

export function folderBinding(folder: FolderWorkspace, identity: string) {
  return `v1:${digest([identity, folder.id, folder.createdAt, folder.folderPath])}`
}

export function hasFolderMembership(store: Store, folder: FolderWorkspace, viewer: string) {
  if (
    !folder.projectId ||
    !folder.localProjectBinding ||
    folder.creatorProvenance?.kind !== 'host'
  ) {
    return false
  }
  const member = folderProject(store, folder.projectGroupId, folder.projectId, viewer)
  return (
    !!member &&
    folder.folderPath === member.path &&
    folder.localProjectBinding === folderBinding(folder, member.identity)
  )
}
