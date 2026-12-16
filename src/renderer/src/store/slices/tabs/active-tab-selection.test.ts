import { expect, it } from 'vitest'
import { worktreeWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { selectFrontTab } from './active-tab-selection'

it('finds the focused Git chat when selection uses the scoped workspace key', () => {
  const worktreeId = 'repo::/project'
  const chat: Tab = {
    id: 'chat-tab',
    entityId: 'session',
    groupId: 'focused',
    worktreeId,
    executionHostId: 'runtime:remote',
    contentType: 'agent-session',
    label: 'Chat',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 0
  }
  const state = {
    activeView: 'terminal',
    activeWorkspaceKey: worktreeWorkspaceKey(worktreeId),
    activeWorktreeId: worktreeId,
    activeGroupIdByWorktree: { [worktreeId]: 'focused' },
    groupsByWorktree: {
      [worktreeId]: [{ id: 'focused', worktreeId, activeTabId: 'chat-tab', tabOrder: ['chat-tab'] }]
    },
    unifiedTabsByWorktree: { [worktreeId]: [chat] }
  }

  expect(selectFrontTab(state)?.id).toBe('chat-tab')
  expect(selectFrontTab({ ...state, activeView: 'tasks' })).toBeNull()
})

it('resolves the front tab only in the active owner and host bucket', () => {
  const buckets = ['home', 'folder:home', 'person:home:bot:viewer']
  const tabs: Tab[] = buckets.map((worktreeId) => ({
    id: 'pane',
    groupId: 'group',
    entityId: worktreeId,
    worktreeId,
    executionHostId: 'local',
    contentType: 'investment',
    label: '',
    customLabel: null,
    color: null,
    createdAt: 0,
    sortOrder: 0
  }))
  const state = {
    activeView: 'terminal',
    activeWorkspaceExecutionHostId: 'local',
    activeGroupIdByWorktree: Object.fromEntries(buckets.map((id) => [id, 'group'])),
    groupsByWorktree: Object.fromEntries(
      buckets.map((worktreeId) => [
        worktreeId,
        [{ id: 'group', worktreeId, activeTabId: 'pane', tabOrder: ['pane'] }]
      ])
    ),
    unifiedTabsByWorktree: Object.fromEntries(tabs.map((tab) => [tab.worktreeId, [tab]]))
  }
  const front = (activeWorkspaceKey: string, activeWorktreeId: string, host = 'local') =>
    selectFrontTab({
      ...state,
      activeWorkspaceKey,
      activeWorktreeId,
      activeWorkspaceExecutionHostId: host
    })?.entityId
  expect(front('worktree:home', 'home')).toBe('home')
  expect(front('folder:home', 'folder:home')).toBe('folder:home')
  expect(front('person:home:bot:viewer', 'person:home:bot:viewer')).toBe('person:home:bot:viewer')
  expect(front('folder:home', 'person:home:bot:viewer')).toBeUndefined()
  expect(front('worktree:home', 'home', 'runtime:other')).toBeUndefined()
})
