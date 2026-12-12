import { shallow } from 'zustand/vanilla/shallow'
import { isAgentSessionId } from '../../../../shared/agent-session/identity/agent-session-id'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import type { PortfolioScope, PortfolioView } from '../../../../shared/portfolio/portfolio'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { investmentSessionTabs, type SessionScope } from './investment-sessions'
import { workspaceKey } from './investment-state'

// The host supplies an independently resolved scope and a public source label, and aborts on retarget or revocation.
export type PortfolioInput = Readonly<{
  current: PortfolioScope
  agent: NonNullable<Tab['agentSessionAgent']>
  sourceLabel: string
  signal: AbortSignal
  view: PortfolioView | null
}>

export function canDisplayPortfolio(
  state: Parameters<typeof investmentSessionTabs>[0],
  scope: SessionScope,
  input: PortfolioInput
): boolean {
  const { current, view, signal, agent } = input
  if (
    signal.aborted ||
    view?.status !== 'ready' ||
    !view.head ||
    view.head.object.sourceId !== current.sourceId ||
    !shallow(current, view.scope) ||
    workspaceKey(scope) !== workspaceKey(current) ||
    !isAgentSessionId(current.sessionId) ||
    !investmentSessionTabs(state, scope).some((tab) => tab.entityId === current.sessionId)
  ) {
    return false
  }
  // Drafts allow inferred hosts. Every copy of a portfolio session needs an explicit binding.
  return state.unifiedTabsByWorktree[scope.workspace].every(
    (tab) =>
      tab.entityId !== current.sessionId ||
      !isStructuredTab(tab) ||
      (tab.executionHostId === scope.host && tab.agentSessionAgent === agent)
  )
}
