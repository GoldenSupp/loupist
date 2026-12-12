import { isOrcaSessionId } from '../../../shared/agent-session/identity/orca-session-address'
import { actsForOwner } from '../../../shared/bots/bot-acts-for'
import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { isPersonWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import type { AgentSessionExecutionLocation } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { isBotsProjectGroup } from '../../bots/bot-home'
import { chatPersonOf } from '../../bots/team-share/chat-tab-person'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  isRecordedStructuredWorkerSession,
  resolveStructuredWorkerIdentityForSession
} from '../../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { getActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { localViewer, hasFolderMembership } from './local-folder-project'
import { workspaceOwner } from './paper-authority'
import { projectOwnerSource } from './project-owner-source'
import { digest, matchesProjectRoot } from './project-root-record'

type Target = { sessionId: string; workspace: string; projectId: string }

export function projectAssignment(
  runtime: OrcaRuntimeService,
  sessionId: string,
  location: AgentSessionExecutionLocation
) {
  const source = projectOwnerSource(runtime)
  const { workspaceId: workspace, workspaceKind } = location
  if (!source || !isNativeLocalLocation(location) || isPersonWorkspaceKey(workspace)) {
    return null
  }
  const { store, account } = source
  const auth = account.getAuthStatus()
  const viewer = localViewer(auth)
  if (!viewer) {
    return null
  }
  const key = parseWorkspaceKey(workspace)
  const folder =
    workspaceKind === 'folder' && key?.type === 'folder'
      ? store.getFolderWorkspace(key.folderWorkspaceId)
      : undefined
  const worktree =
    workspaceKind === 'git-worktree' ? store.peekWorktreeMetaForHost(workspace, 'local') : undefined
  const member = folder ?? worktree
  const projectId = member?.projectId
  if (
    !projectId ||
    (folder && !hasFolderMembership(store, folder, viewer)) ||
    member?.creatorProvenance?.kind === 'paired-device' ||
    (worktree && 'runtimeOwnerEnvironmentId' in worktree && worktree.runtimeOwnerEnvironmentId)
  ) {
    return null
  }
  const project = store.getProjects().find((p) => p.id === projectId)
  if (!project || !Number.isSafeInteger(project.createdAt)) {
    return null
  }
  const owner = JSON.stringify(['project', projectId])
  const identity = workspaceOwner(
    store,
    { workspace, kind: 'project', instance: worktree?.instanceId, sessionId, owner },
    !!folder,
    isBotsProjectGroup
  )
  if (!identity) {
    return null
  }
  const fingerprint = digest([
    [auth.activeProfileId, auth.cloud?.userId, auth.cloud?.activeOrgId],
    ...(folder ? [folder.localProjectBinding] : []),
    workspace,
    workspaceKind,
    projectId,
    project.createdAt,
    worktree?.instanceId,
    identity
  ])
  return { projectId, fingerprint }
}

export function currentProjectRoot(runtime: OrcaRuntimeService, sessionId: string) {
  const host = getStructuredAgentSessionHost()
  const source = projectOwnerSource(runtime)
  if (!source || !host || !isOrcaSessionId(sessionId)) {
    return null
  }
  const records = host.deps.store
  const row = records.getConversation(sessionId)
  if (
    !row ||
    row.sessionId !== sessionId ||
    !Number.isSafeInteger(row.createdAt) ||
    row.forkedFrom ||
    row.conversationCommand?.command === 'clear' ||
    records.readOnly ||
    records.isSessionUnreadable(sessionId) ||
    records.deletedChats.hasSession(sessionId) ||
    records.latestClearedFrom(sessionId) !== null ||
    !records.isSessionTabVisible(sessionId) ||
    !host.getSessionTabId(sessionId) ||
    host.sessionAgent(sessionId) !== row.provider ||
    host.deps.sessionMembershipCurrent?.(sessionId) !== true ||
    host.deps.teammateListsChat?.(sessionId, row.location.workspaceId) !== false
  ) {
    return null
  }
  const assigned = projectAssignment(runtime, sessionId, row.location)
  const database = runtime.getExistingOrchestrationDbForReceipts()
  if (
    !assigned ||
    !database ||
    resolveStructuredWorkerIdentityForSession(sessionId, database) ||
    isRecordedStructuredWorkerSession(sessionId, database) ||
    runtime.teammateChatTabSessionIds().has(sessionId)
  ) {
    return null
  }
  const stamp = database.listBotConversationActsFor([sessionId]).get(sessionId)
  if (
    stamp &&
    (!Array.isArray(stamp.actsFor) ||
      !actsForOwner(stamp.actsFor) ||
      (stamp.listHolder !== undefined && stamp.listHolder !== 'owner'))
  ) {
    return null
  }
  const person = chatPersonOf(runtime, source.store.getBots(), sessionId)
  if (person.starter !== 'owner' || person.tab !== 'owner') {
    return null
  }
  const binding = digest([sessionId, row.createdAt, row.provider, assigned.fingerprint])
  return { host, database, row, assigned, binding }
}

export function readLocalProjectOwner(
  runtime: OrcaRuntimeService,
  { sessionId, workspace, projectId }: Target
): string | null {
  try {
    const caller = getActiveRpcCaller()
    if (caller && caller.kind !== 'desktop') {
      return null
    }
    const root = currentProjectRoot(runtime, sessionId)
    if (
      !root ||
      root.row.location.workspaceId !== workspace ||
      root.assigned.projectId !== projectId ||
      !matchesProjectRoot(root.database, sessionId, root.binding)
    ) {
      return null
    }
    return root.binding
  } catch {
    return null
  }
}
