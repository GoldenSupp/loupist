import { normalizeWorkspaceSessionKeyToWorkspaceId } from '../../../../../shared/workspace/identity/workspace-scope'
import type { Tab, TabGroup } from '../../../../../shared/workspace-layout/tab-groups/tab-types'

/** The active group's active tab in a worktree. */
export function selectActiveTabForWorktree(
  state: {
    activeGroupIdByWorktree: Record<string, string>
    groupsByWorktree: Record<string, TabGroup[]>
    unifiedTabsByWorktree: Record<string, Tab[]>
  },
  worktreeId: string
): Tab | null {
  const groupId = state.activeGroupIdByWorktree[worktreeId]
  const group = (state.groupsByWorktree[worktreeId] ?? []).find(
    (candidate) => candidate.id === groupId
  )
  if (!group?.activeTabId) {
    return null
  }
  return (
    (state.unifiedTabsByWorktree[worktreeId] ?? []).find((tab) => tab.id === group.activeTabId) ??
    null
  )
}

type ActiveWorkspace = {
  activeWorkspaceKey: string | null
  activeWorktreeId: string | null
}

// Worktrees use bare ids. Folder and person keys are already distinct tab buckets.
export function selectActiveTabBucket({
  activeWorkspaceKey,
  activeWorktreeId
}: ActiveWorkspace): string | null {
  if (!activeWorkspaceKey) {
    return activeWorktreeId
  }
  const bucket = normalizeWorkspaceSessionKeyToWorkspaceId(activeWorkspaceKey)
  return activeWorktreeId && activeWorktreeId !== bucket ? null : bucket
}

type FrontTabState = ActiveWorkspace &
  Parameters<typeof selectActiveTabForWorktree>[0] & {
    activeView: string
    activeWorkspaceExecutionHostId?: string | null
  }

// A chat can target a different machine from its workspace. The picker needs that host.
export function selectFrontTabForHostResolution(state: FrontTabState): Tab | null {
  const bucket = selectActiveTabBucket(state)
  if (!bucket || state.activeView !== 'terminal') {
    return null
  }
  const tab = selectActiveTabForWorktree(state, bucket)
  return tab?.worktreeId === bucket && tab.groupId === state.activeGroupIdByWorktree[bucket]
    ? tab
    : null
}

export function selectFrontTab(state: FrontTabState): Tab | null {
  const tab = selectFrontTabForHostResolution(state)
  return state.activeWorkspaceExecutionHostId &&
    tab?.executionHostId &&
    state.activeWorkspaceExecutionHostId !== tab.executionHostId
    ? null
    : tab
}
