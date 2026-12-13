import { useShallow } from 'zustand/react/shallow'
import { useStore } from 'zustand'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { selectActiveTabBucket, selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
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
import { isOwnWorkspaceKey } from '@/lib/workspace/ownership/own-workspace-entries'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { investmentSessionTabs, type SessionScope } from './investment-sessions'
import { activeViews, useRegisteredViews } from './registered-views'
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

export type Context = SessionScope & {
  title: string
  workspaceName: string
  hostName: string
}

function activeHost(state: AppState) {
  const id = selectActiveTabBucket(state)
  return id && isOwnWorkspaceKey(id)
    ? (state.activeWorkspaceExecutionHostId ?? recordedWorkspaceOwner(state, id))
    : null
}

export function useInvestmentContext(): Context | null {
  const id = useAppStore(selectActiveTabBucket)
  const host = useAppStore(activeHost)
  const bot = useWorkspaceAgent(id, host ?? undefined)
  const group = useBotGroupForWorkspace(id)
  return useAppStore(
    useShallow((state) =>
      group || selectActiveTabBucket(state) !== id || activeHost(state) !== host
        ? null
        : resolveContext(state, bot)
    )
  )
}

function resolveContext(
  state: AppState,
  bot: ReturnType<typeof useWorkspaceAgent>
): Context | null {
  const id = selectActiveTabBucket(state)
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
      agent: bot.agent,
      title: bot.agent.name,
      workspaceName: bot.agent.name
    }
  }
  const parsed = parseWorkspaceKey(id)
  const folder =
    parsed?.type === 'folder'
      ? findIndexedFolderWorkspaceOwner(
          selectFolderWorkspaces(state),
          parsed.folderWorkspaceId,
          host
        )
      : null
  const worktree = findIndexedWorktreeOwnerForHost(selectWorktreesByRepo(state), id, host)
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
    ? resolveWorkspaceAgent(
        readBots(),
        selectActiveTabBucket(state),
        activeHost(state) ?? undefined
      )
    : null
  const live = resolveContext(state, bot)
  return !!live && workspaceKey(live) === workspaceKey(scope)
}

export function useInvestment(scope: Context) {
  const book = bookFor(scope)
  const key = workspaceKey(scope)
  const history = useStore(book, (s) => s.history)
  const registered = useRegisteredViews(scope)
  const workspace = useStore(book, (s) => s.workspaces.get(key) ?? emptyWorkspace)
  const assets = useStore(book, (s) => s.assets)
  const active = useAppStore(selectFrontTab)
  const tabs = useAppStore(useShallow((state) => investmentSessionTabs(state, scope)))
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
  function target(session: string) {
    const state = useAppStore.getState()
    return matches(state, scope)
      ? investmentSessionTabs(state, scope).find((item) => item.entityId === session)
      : undefined
  }
  function returnTo(session: string) {
    const tab = target(session)
    if (tab) {
      const state = useAppStore.getState()
      state.activateTab(tab.id, { worktreeId: scope.workspace })
      state.focusGroup(scope.workspace, tab.groupId)
    }
  }
  function canUseSession(session: string) {
    return !!target(session)
  }
  return {
    scope,
    actions,
    workspace,
    history,
    registered,
    current: activeViews(history.at(-1), registered),
    sessions,
    active,
    assets,
    open,
    returnTo,
    canUseSession
  }
}
export type InvestmentModel = ReturnType<typeof useInvestment>
