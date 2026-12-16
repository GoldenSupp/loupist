// Main records the window's IDs. The emulator and investment views stay on the desktop.

import { applied, refuse, updateTab, type Applied } from './workspace-layout-command-steps'
import type { CommandOf, LayoutContext } from '../workspace-layout-command-types'
import { drawnTabOpen, withSendersGroup } from './workspace-layout-content-commands'
import type { LayoutContentTab, WorkspaceLayoutModel } from '../workspace-layout-model'
import { placeContentTab } from './workspace-layout-tab-commands'

export function openDesktopTab(
  model: WorkspaceLayoutModel,
  command: CommandOf<'openSimulatorTab' | 'openInvestmentTab'>,
  context: LayoutContext
): Applied {
  const key = command.workspace
  const kind = command.type === 'openInvestmentTab' ? 'investment' : 'simulator'
  const entityId = command.type === 'openInvestmentTab' ? command.entityId : command.tabId
  if (command.type === 'openInvestmentTab' && command.previousEntityId !== undefined) {
    const tab = model.workspaces[key]?.tabs.find((entry) => entry.id === command.tabId)
    if (!tab || tab.kind !== 'investment' || context.visibility?.tab(tab) === false) {
      return refuse('tab_not_found')
    }
    if (tab.entityId === entityId) {
      return applied(model, { tabId: tab.id })
    }
    if (tab.entityId !== command.previousEntityId) {
      return refuse('tab_exists')
    }
    return updateTab(model, key, { ...tab, entityId }, { tabId: tab.id })
  }
  const drawn = drawnTabOpen(
    model,
    key,
    command.tabId,
    (tab) => tab.kind === kind && tab.entityId === entityId
  )
  if (drawn) {
    return drawn
  }
  const workspace = model.workspaces[key]
  if (
    command.groupId &&
    workspace?.groups.length &&
    !workspace.groups.some((entry) => entry.id === command.groupId)
  ) {
    return refuse('group_not_found')
  }
  const tab: LayoutContentTab = {
    id: command.tabId,
    entityId,
    kind,
    createdAt: command.createdAt ?? context.now(),
    customTitle: null,
    color: null
  }
  const target = withSendersGroup(model, key, command.groupId)
  return applied(placeContentTab(target, key, tab, command, context).model, { tabId: tab.id })
}
