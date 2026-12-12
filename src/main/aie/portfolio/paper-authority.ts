import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import { isPersonWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { splitWorktreeId } from '../../../shared/worktree/id'
import type { PortfolioTarget } from '../../../shared/portfolio/desktop'
import type { Store } from '../../persistence/loading-store/store'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { OrcaProfileAuthStatus } from '../../../shared/orca-profiles/orca-profiles'
import type { ProjectGroup } from '../../../shared/project/groups/project-group-types'

type Catalog = Pick<
  Store,
  | 'getFolderWorkspace'
  | 'getProjectGroups'
  | 'getProjects'
  | 'getBots'
  | 'peekWorktreeMetaForHost'
  | 'getRepoForHost'
  | 'getProjectHostSetups'
>

function local(row: { connectionId?: string | null; executionHostId?: string | null }) {
  return row.connectionId == null && (row.executionHostId ?? 'local') === 'local'
}

export function workspaceOwner(
  store: Catalog,
  target: Pick<PortfolioTarget, 'workspace' | 'kind' | 'sessionId' | 'owner' | 'instance'>,
  folder: boolean,
  botsGroup: (group: ProjectGroup) => boolean
) {
  const { workspace, owner, instance, kind, sessionId } = target
  function project(id: string) {
    return (
      owner === JSON.stringify(['project', id]) &&
      store.getProjects().filter((p) => p.id === id).length === 1
    )
  }
  if (folder) {
    const key = parseWorkspaceKey(workspace)
    if (key?.type !== 'folder' || instance !== undefined) {
      return null
    }
    const row = store.getFolderWorkspace(key.folderWorkspaceId)
    if (
      !row ||
      row.id !== key.folderWorkspaceId ||
      !local(row) ||
      row.isArchived ||
      row.orcadRetained ||
      row.botOwner
    ) {
      return null
    }
    const groups = store.getProjectGroups().filter((g) => g.id === row.projectGroupId)
    if (groups.length !== 1 || !local(groups[0])) {
      return null
    }
    const homes = store.getBots().filter((b) => b.folderWorkspaceId === row.id)
    if (kind === 'bot') {
      const bot = homes[0]
      if (
        !botsGroup(groups[0]) ||
        homes.length !== 1 ||
        bot.id !== owner ||
        bot.hostId !== 'local' ||
        bot.projectId ||
        bot.shareViewer ||
        bot.chatSessionId !== sessionId ||
        row.projectId ||
        bot.shares?.some((s) => s.kind === 'account' && s.homeSessionId === sessionId)
      ) {
        return null
      }
    } else if (
      homes.length ||
      botsGroup(groups[0]) ||
      !(row.projectId ? project(row.projectId) : owner === JSON.stringify(['folder', row.id]))
    ) {
      return null
    }
    return [row.folderPath, row.createdAt, row.projectGroupId]
  }
  const parts = splitWorktreeId(workspace)
  if (kind !== 'project' || !parts?.repoId || !parts.worktreePath || !instance) {
    return null
  }
  const repo = store.getRepoForHost(parts.repoId, 'local')
  const meta = store.peekWorktreeMetaForHost(workspace, 'local')
  if (
    !repo ||
    !local(repo) ||
    repo.orcadRetained ||
    !meta ||
    meta.instanceId !== instance ||
    meta.isArchived ||
    meta.botOwner ||
    (meta.hostId ?? 'local') !== 'local'
  ) {
    return null
  }
  const setups = store
    .getProjectHostSetups()
    .filter((s) => s.hostId === 'local' && s.repoId === repo.id)
  if (
    !setups.length &&
    !meta.projectId &&
    !meta.projectHostSetupId &&
    owner === JSON.stringify(['repo', repo.id])
  ) {
    return [repo.id, repo.path]
  }
  const setup = setups[0]
  if (
    setups.length !== 1 ||
    !local(setup) ||
    setup.path !== repo.path ||
    setup.setupState !== 'ready' ||
    (meta.projectId && meta.projectId !== setup.projectId) ||
    (meta.projectHostSetupId && meta.projectHostSetupId !== setup.id) ||
    !project(setup.projectId)
  ) {
    return null
  }
  return [repo.id, repo.path, setup.id]
}

// A renderer target is only an expectation. Derive the binding again from the host at every use.
export function paperAuthority(
  target: PortfolioTarget,
  store: Catalog,
  host: StructuredAgentSessionHost,
  auth: OrcaProfileAuthStatus,
  botsGroup: (group: ProjectGroup) => boolean
): string | null {
  const { sessionId, workspace, viewer, agent, sessionTabId } = target
  if (
    !auth.activeProfileId ||
    auth.managedGate?.blocked ||
    auth.credentialError ||
    (auth.cloud
      ? auth.state !== 'connected'
      : auth.state !== 'local' && auth.state !== 'unconfigured') ||
    viewer !==
      JSON.stringify([auth.activeProfileId, auth.cloud?.userId, auth.cloud?.activeOrgId, null]) ||
    isPersonWorkspaceKey(workspace) ||
    sessionId.startsWith('bot-group-')
  ) {
    return null
  }
  const records = host.deps.store
  const row = records.getConversation(sessionId)
  if (
    !row ||
    row.sessionId !== sessionId ||
    records.readOnly ||
    records.isSessionUnreadable(sessionId) ||
    records.deletedChats.hasSession(sessionId) ||
    row.conversationCommand?.command === 'clear' ||
    !isNativeLocalLocation(row.location) ||
    row.location.workspaceId !== workspace ||
    row.provider !== agent ||
    host.sessionAgent(sessionId) !== agent ||
    !records.isSessionTabVisible(sessionId) ||
    host.getSessionTabId(sessionId) !== sessionTabId ||
    host.deps.sessionMembershipCurrent?.(sessionId) !== true ||
    host.deps.teammateListsChat?.(sessionId, workspace) !== false
  ) {
    return null
  }
  const identity = workspaceOwner(store, target, row.location.workspaceKind === 'folder', botsGroup)
  return (
    identity &&
    JSON.stringify([identity, row.createdAt, row.currentFence, row.reopenedAt, auth.state])
  )
}
