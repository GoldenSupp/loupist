import { useAppStore } from '@/store'
import type { AutomationsPageLocation } from './automation-page-state'

export function openWorkspaceAutomations(
  location: AutomationsPageLocation = { page: 'list' }
): void {
  const state = useAppStore.getState()
  state.openAutomationsPage()
  state.setAutomationsWorkspaceOnly(true)
  state.setPendingAutomationRunNavigation(null)
  state.setAutomationHostFilter({ kind: 'all' })
  state.setAutomationsPageLocationRequest(location)
}
