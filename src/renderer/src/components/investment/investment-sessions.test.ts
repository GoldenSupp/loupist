import { expect, it } from 'vitest'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { investmentSessionTabs, type SessionScope } from './investment-sessions'

const workspace = 'folder:home'
const paired = 'runtime:env-1' as const
const agent = {
  id: 'bot',
  hostId: 'local',
  folderWorkspaceId: 'home',
  chatSessionId: 'main'
} as const
const scope: SessionScope = {
  viewer: 'viewer',
  kind: 'bot',
  owner: 'bot',
  workspace,
  host: 'local',
  agent
}
const tab: Tab = {
  id: 'legacy',
  worktreeId: workspace,
  entityId: 'side',
  groupId: 'one',
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  label: 'Legacy',
  customLabel: null,
  color: null,
  createdAt: 0,
  sortOrder: 0
}
const state = {
  activeWorktreeId: workspace,
  activeWorkspaceExecutionHostId: 'local' as const,
  folderWorkspaces: [makeFolderWorkspace({ id: 'home' })],
  projectGroups: [{ id: 'group-1' }],
  unifiedTabsByWorktree: { [workspace]: [tab] }
}

it('requires proof of local ownership for a hostless bot chat even during partition restore', () => {
  const restored = {
    ...state,
    restoredRuntimeHostIdByWorkspaceSessionKey: { [workspace]: paired }
  }
  expect(investmentSessionTabs(state, scope).map((t) => t.entityId)).toEqual(['side'])
  expect(investmentSessionTabs(restored, scope)).toEqual([])
  const project: SessionScope = { ...scope, kind: 'project', owner: 'project', agent: undefined }
  expect(investmentSessionTabs(restored, project)).toEqual([])
  expect(investmentSessionTabs(state, project).map((t) => t.entityId)).toEqual(['side'])
  const remote = {
    ...restored,
    activeWorkspaceExecutionHostId: paired,
    folderWorkspaces: [makeFolderWorkspace({ id: 'home', executionHostId: paired })]
  }
  const bot: SessionScope = { ...scope, host: paired, agent: { ...agent, hostId: paired } }
  expect(investmentSessionTabs(remote, bot)).toEqual([])
  expect(
    investmentSessionTabs(
      { ...remote, unifiedTabsByWorktree: { [workspace]: [{ ...tab, executionHostId: paired }] } },
      bot
    ).map((t) => t.entityId)
  ).toEqual(['side'])
})

it('refuses only the colliding draft key even when a matching explicit chat is present', () => {
  const explicit: Tab = { ...tab, id: 'current', executionHostId: 'local' }
  const independent = { ...explicit, id: 'another', entityId: 'other' }
  const chats = [explicit, independent]
  const restored = {
    ...state,
    restoredRuntimeHostIdByWorkspaceSessionKey: { [workspace]: paired }
  }
  const offered = (buckets: Record<string, Tab[]>) =>
    investmentSessionTabs({ ...restored, unifiedTabsByWorktree: buckets }, scope).map(
      (t) => t.entityId
    )
  expect(offered({ [workspace]: chats })).toEqual(['side', 'other'])
  expect(offered({ [workspace]: [...chats, tab] })).toEqual(['other'])
  expect(offered({ [workspace]: [tab, ...chats] })).toEqual(['other'])
  const viewed = 'person:home:bot:viewer'
  expect(offered({ [workspace]: chats, [viewed]: [{ ...tab, worktreeId: viewed }] })).toEqual([
    'other'
  ])
  expect(
    offered({
      [workspace]: chats,
      'folder:second': [{ ...tab, worktreeId: 'folder:second', executionHostId: paired }]
    })
  ).toEqual(['other'])
})
