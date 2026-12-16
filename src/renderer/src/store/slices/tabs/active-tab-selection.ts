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

export const frontTabKeys = [
  'activeWorkspaceKey',
  'activeWorktreeId',
  'activeWorkspaceExecutionHostId',
  'activeView',
  'activeGroupIdByWorktree',
  'groupsByWorktree',
  'unifiedTabsByWorktree'
] as const

/** The tab in front of the window while the workspace's tabs are the view. */
export function selectFrontTab(
  state: ActiveWorkspace &
    Parameters<typeof selectActiveTabForWorktree>[0] & {
      activeView: string
      activeWorkspaceExecutionHostId?: string | null
    }
): Tab | null {
  const bucket = selectActiveTabBucket(state)
  if (!bucket || state.activeView !== 'terminal') {
    return null
  }
  const tab = selectActiveTabForWorktree(state, bucket)
  if (
    !tab ||
    tab.worktreeId !== bucket ||
    tab.groupId !== state.activeGroupIdByWorktree[bucket] ||
    (state.activeWorkspaceExecutionHostId &&
      tab.executionHostId &&
      state.activeWorkspaceExecutionHostId !== tab.executionHostId)
  ) {
    return null
  }
  return tab
}
