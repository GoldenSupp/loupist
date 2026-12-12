import { useShallow } from 'zustand/react/shallow'
import { useStore } from 'zustand'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import { getProjectHostSetupForRepoHost } from '@/store/slices/worktrees/listing/worktree-host-ownership'
import { readBots, readBotsEnabled } from '@/lib/bot-catalog'
import { resolveWorkspaceAgent } from '../../../../shared/bots/workspace-agent-resolution'
import { useWorkspaceAgent, useBotGroupForWorkspace } from '../bots/bot-workspace'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { findIndexedRepoOwnerForHost } from '@/lib/workspace/ownership/repo-owner-index'
import {
  findIndexedFolderWorkspaceOwner,
  findIndexedWorktreeOwnerForHost
} from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import { recordedWorkspaceOwner } from '@/lib/workspace/ownership/recorded-workspace-owner'
import { resolveLinkOpenSidePlacement } from '@/lib/links/placement/adjacent-link-open-group'
import { cancelPendingBotThreadOpen } from '@/lib/agent-session/open/bot-thread-open-lifecycle'
import { cancelPendingChatOpen } from '@/lib/agent-session/open/chat-open-intent'
import { clearClientHostedBrowserRowSelection } from '@/runtime/browser/client-hosting/client-hosted-browser-row-state'
import { isPersonWorkspaceKey } from '../../../../shared/workspace/identity/person-workspace-key'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import {
  createInvestmentState,
  emptyWorkspace,
  ownerKey,
  workspaceKey,
  viewEntity,
  workspaceActions,
  type InvestmentScope,
  type InvestmentView,
  type Session
} from './investment-state'

const books = new Map<string, ReturnType<typeof createInvestmentState>>()
function bookFor(scope: InvestmentScope) {
  const key = ownerKey(scope)
  let book = books.get(key)
  if (!book) {
    book = createInvestmentState()
    books.set(key, book)
  }
  return book
}

export type Context = InvestmentScope & {
  title: string
  workspaceName: string
  hostName: string
}

function activeHost(state: AppState) {
  const id = state.activeWorktreeId
  return id && !isPersonWorkspaceKey(id)
    ? (state.activeWorkspaceExecutionHostId ?? recordedWorkspaceOwner(state, id))
    : null
}

export function useInvestmentContext(): Context | null {
  const id = useAppStore((state) => state.activeWorktreeId)
  const host = useAppStore(activeHost)
  const bot = useWorkspaceAgent(id, host ?? undefined)
  const group = useBotGroupForWorkspace(id)
  return useAppStore(
    useShallow((state) =>
      group || state.activeWorktreeId !== id || activeHost(state) !== host
        ? null
        : resolveContext(state, bot)
    )
  )
}

function resolveContext(
  state: AppState,
  bot: ReturnType<typeof useWorkspaceAgent>
): Context | null {
  const id = state.activeWorktreeId
  const host = activeHost(state)
  const profile = state.activeOrcaProfileId
  const auth = state.orcaProfileAuthStatus
  if (
    !id ||
    !host ||
    !profile ||
    ORCA_LAYOUT_OWNER_IS_MAIN ||
    state.activeView !== 'terminal' ||
    state.orcaProfileSwitching ||
    (auth && auth.activeProfileId !== profile)
  ) {
    return null
  }
  const viewer = JSON.stringify([
    profile,
    auth?.cloud?.userId,
    auth?.cloud?.activeOrgId,
    bot?.agent.shareViewer?.accountId
  ])
  const base = {
    viewer,
    workspace: id,
    host,
    hostName: selectExecutionHostDisplayLabel(state, host)
  }
  if (bot) {
    if (!bot.isOwnWorkspace || bot.agent.hostId !== host) {
      return null
    }
    return {
      ...base,
      kind: 'bot' as const,
      owner: bot.agent.id,
      title: bot.agent.name,
      workspaceName: bot.agent.name
    }
  }
  const parsed = parseWorkspaceKey(id)
  const folder =
    parsed?.type === 'folder'
      ? findIndexedFolderWorkspaceOwner(state.folderWorkspaces, parsed.folderWorkspaceId, host)
      : null
  const worktree = findIndexedWorktreeOwnerForHost(state.worktreesByRepo, id, host)
  if ((!folder && !worktree) || (folder && folder.botOwner)) {
    return null
  }
  const repo = worktree && findIndexedRepoOwnerForHost(state.repos, worktree.repoId, host)
  const projectId =
    folder?.projectId ??
    worktree?.projectId ??
    (repo ? getProjectHostSetupForRepoHost(state, repo.id, host)?.projectId : undefined)
  const title =
    state.projects.find((project) => project.id === projectId)?.displayName ??
    repo?.displayName ??
    folder?.name
  if (!title) {
    return null
  }
  const owner = projectId
    ? JSON.stringify(['project', projectId])
    : JSON.stringify([folder ? 'folder' : 'repo', folder?.id ?? repo?.id])
  return {
    ...base,
    kind: 'project' as const,
    owner,
    title,
    workspaceName: folder?.name ?? worktree?.displayName ?? title,
    instance: worktree?.instanceId
  }
}

function matches(state: AppState, scope: Context) {
  const bot = readBotsEnabled()
    ? resolveWorkspaceAgent(readBots(), state.activeWorktreeId, activeHost(state) ?? undefined)
    : null
  const live = resolveContext(state, bot)
  return !!live && workspaceKey(live) === workspaceKey(scope)
}

function sessionTabs(state: AppState, scope: Context) {
  const tabs = state.unifiedTabsByWorktree[scope.workspace] ?? []
  const unique = new Map<string, (typeof tabs)[number]>()
  for (const tab of tabs) {
    if (
      !isStructuredTab(tab) ||
      tab.worktreeId !== scope.workspace ||
      !tab.entityId ||
      (tab.executionHostId ?? recordedWorkspaceOwner(state, scope.workspace)) !== scope.host
    ) {
      continue
    }
    unique.set(tab.entityId, tab)
  }
  return [...unique.values()]
}

export function useInvestment(scope: Context) {
  const book = bookFor(scope)
  const key = workspaceKey(scope)
  const history = useStore(book, (s) => s.history)
  const workspace = useStore(book, (s) => s.workspaces.get(key) ?? emptyWorkspace)
  const assets = useStore(book, (s) => s.assets)
  const active = useAppStore((state) => selectActiveTabForWorktree(state, scope.workspace))
  const tabs = useAppStore(useShallow((state) => sessionTabs(state, scope)))
  const sessions: Session[] = tabs.map((tab) => ({
    id: tab.entityId,
    label: [tab.customLabel ?? tab.label, tab.agentSessionAgent, tab.entityId.slice(-8)]
      .filter(Boolean)
      .join(' · ')
  }))
  const actions = workspaceActions(book, scope)
  function open(view: InvestmentView, label: string, beside = false) {
    const state = useAppStore.getState()
    if (!matches(state, scope)) {
      return
    }
    const id = scope.workspace
    const entityId = viewEntity(scope, view)
    cancelPendingBotThreadOpen()
    cancelPendingChatOpen()
    clearClientHostedBrowserRowSelection()
    const placement = beside
      ? resolveLinkOpenSidePlacement({
          groups: state.groupsByWorktree[id] ?? [],
          layout: state.layoutByWorktree[id],
          sourceGroupId: state.activeGroupIdByWorktree[id]
        })
      : null
    const existing = state.unifiedTabsByWorktree[id]?.find(
      (tab) =>
        tab.contentType === 'investment' &&
        tab.executionHostId === scope.host &&
        tab.entityId === entityId &&
        (!placement || ('groupId' in placement && placement.groupId === tab.groupId))
    )
    const tab =
      existing ??
      state.createUnifiedTab(id, 'investment', {
        entityId,
        label,
        executionHostId: scope.host,
        ...(placement && 'split' in placement
          ? { split: { ...placement.split, activate: true } }
          : { targetGroupId: placement?.groupId })
      })
    state.activateTab(tab.id, { worktreeId: id })
    state.focusGroup(id, tab.groupId)
  }
  function returnTo(session: string) {
    const state = useAppStore.getState()
    if (!matches(state, scope)) {
      return
    }
    const tab = sessionTabs(state, scope).find((item) => item.entityId === session)
    if (tab) {
      state.activateTab(tab.id, { worktreeId: scope.workspace })
      state.focusGroup(scope.workspace, tab.groupId)
    }
  }
  function canAppend(session: string): boolean {
    const state = useAppStore.getState()
    if (
      !matches(state, scope) ||
      !sessionTabs(state, scope).some((item) => item.entityId === session)
    ) {
      return false
    }
    // Orca's composer draft key is a session id. Refuse a collision, including a mirrored chat on another host.
    for (const [id, bucket] of Object.entries(state.unifiedTabsByWorktree)) {
      if (
        bucket.some(
          (tab) =>
            isStructuredTab(tab) &&
            tab.entityId === session &&
            (id !== scope.workspace ||
              (tab.executionHostId ?? recordedWorkspaceOwner(state, id)) !== scope.host)
        )
      ) {
        return false
      }
    }
    return true
  }
  return {
    scope,
    actions,
    workspace,
    history,
    current: history.at(-1),
    sessions,
    active,
    assets,
    open,
    returnTo,
    canAppend
  }
}
export type InvestmentModel = ReturnType<typeof useInvestment>
