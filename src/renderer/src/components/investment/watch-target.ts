import { shallow } from 'zustand/vanilla/shallow'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { readBots, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { readBotGroups, subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import { isOrcaSessionId } from '../../../../shared/agent-session/identity/orca-session-address'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { resolveWorkspaceAgent } from '../../../../shared/bots/workspace-agent-resolution'
import { botOfHomeWorkspace } from '../../../../shared/bots/bot-homes'
import type { DesktopAssets } from '../../../../shared/desktop-assets'
import type { PortfolioTarget } from '../../../../shared/portfolio/desktop'
import { resolveTabGroupEdgesById } from '../tab-group/panel/tab-group-frame'
import type { InvestmentModel } from './investment-context'
import { viewEntity } from './investment-state'
import { openWatchSession, type WatchState } from './watch-session'

function watchTarget(model: InvestmentModel, sessionId: string): PortfolioTarget | null {
  const state = useAppStore.getState()
  const { workspace, host, owner, viewer, kind, instance } = model.scope
  const auth = state.orcaProfileAuthStatus
  const pane = selectFrontTab(state)
  if (
    document.hidden ||
    host !== 'local' ||
    auth?.managedGate?.blocked ||
    auth?.credentialError ||
    auth?.state === 'reconnect-required' ||
    !pane ||
    pane.contentType !== 'investment' ||
    pane.entityId !== viewEntity(model.scope, 'watch') ||
    pane.worktreeId !== workspace ||
    pane.executionHostId !== host ||
    state.activeGroupIdByWorktree[workspace] !== pane.groupId ||
    !isOrcaSessionId(sessionId) ||
    !model.canUseSession(sessionId) ||
    botOfHomeWorkspace(readBotGroups(), workspace) ||
    (kind === 'bot' &&
      (model.scope.agent?.chatSessionId !== sessionId ||
        resolveWorkspaceAgent(readBots(), workspace, host)?.agent.chatSessionId !== sessionId))
  ) {
    return null
  }
  const tabs = state.unifiedTabsByWorktree[workspace] ?? []
  const chats = tabs.filter((tab) => isStructuredTab(tab) && tab.entityId === sessionId)
  const chat = chats[0]
  const leaves = resolveTabGroupEdgesById(state.layoutByWorktree?.[workspace])
  if (
    tabs.filter((tab) => tab.contentType === 'investment' && tab.entityId === pane.entityId)
      .length !== 1 ||
    chats.length !== 1 ||
    !chat?.agentSessionAgent ||
    chat.executionHostId !== host ||
    chat.worktreeId !== workspace ||
    chat.groupId === pane.groupId ||
    !leaves.has(pane.groupId) ||
    !leaves.has(chat.groupId) ||
    state.groupsByWorktree[workspace]?.find((group) => group.id === chat.groupId)?.activeTabId !==
      chat.id
  ) {
    return null
  }
  return {
    paneTabId: pane.id,
    sessionTabId: chat.id,
    sessionId,
    agent: chat.agentSessionAgent,
    workspace,
    viewer,
    kind,
    owner,
    instance
  }
}

export function connectWatch(
  model: InvestmentModel,
  api: DesktopAssets,
  sessionId: string,
  update: (state: WatchState) => void
) {
  const target = watchTarget(model, sessionId)
  if (!target) {
    update('denied')
    return
  }
  return openWatchSession(
    api,
    target,
    () => shallow(target, watchTarget(model, sessionId)),
    (check) => {
      const stops = [
        useAppStore.subscribe(check),
        subscribeToBotChanges(check),
        subscribeToBotGroupChanges(check)
      ]
      document.addEventListener('visibilitychange', check)
      return () => {
        document.removeEventListener('visibilitychange', check)
        for (const stop of stops) {
          stop()
        }
      }
    },
    update
  )
}
