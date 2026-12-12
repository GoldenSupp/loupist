import { expect, it } from 'vitest'
import { createPortfolio, type PortfolioScope } from '../../../../shared/portfolio/portfolio'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { canDisplayPortfolio, type PortfolioInput } from './portfolio-input'

it('hides a retained ready snapshot when its binding changes or is revoked', () => {
  const scope: PortfolioScope = {
    viewer: 'viewer',
    host: 'local',
    kind: 'project',
    owner: 'project',
    workspace: 'folder:one',
    sessionId: 'session-1',
    mode: 'paper',
    sourceId: 'feed',
    routeId: 'read',
    stream: 'positions',
    origin: 'tool',
    grantId: 'first',
    accountId: 'one'
  }
  const tab: Tab = {
    id: 'tab',
    worktreeId: scope.workspace,
    entityId: scope.sessionId,
    executionHostId: scope.host,
    groupId: 'group',
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    label: 'Chat',
    customLabel: null,
    color: null,
    createdAt: 0,
    sortOrder: 0
  }
  const controller = new AbortController()
  const book = createPortfolio(scope, controller.signal)
  book.ingest(
    scope,
    {
      kind: 'snapshot',
      complete: true,
      grantId: 'first',
      accountId: 'one',
      mode: 'paper',
      stream: 'positions',
      object: { sourceId: 'feed', objectId: 'positions', revision: 'one', representation: 'json' },
      revision: 1,
      observedUs: 100,
      holdings: []
    },
    100
  )
  const input: PortfolioInput = {
    current: scope,
    view: book.read(scope, 100, 10),
    signal: controller.signal,
    sourceLabel: 'Example',
    agent: 'codex'
  }
  const state = { unifiedTabsByWorktree: { [scope.workspace]: [tab] } }
  expect(canDisplayPortfolio(state, scope, input)).toBe(true)
  expect(canDisplayPortfolio(state, { ...scope, instance: 'replacement' }, input)).toBe(false)
  expect(
    canDisplayPortfolio(state, scope, { ...input, current: { ...scope, grantId: 'next' } })
  ).toBe(false)
  expect(
    canDisplayPortfolio(
      {
        unifiedTabsByWorktree: {
          [scope.workspace]: [tab, { ...tab, id: 'copy', agentSessionAgent: 'claude' }]
        }
      },
      scope,
      input
    )
  ).toBe(false)
  controller.abort()
  expect(canDisplayPortfolio(state, scope, input)).toBe(false)
})
