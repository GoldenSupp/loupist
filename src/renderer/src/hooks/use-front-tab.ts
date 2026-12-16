import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { useAppStoreFields } from '@/store/use-app-store-keys'

export function useFrontTab() {
  return useAppStoreFields(
    [
      'activeWorkspaceKey',
      'activeWorktreeId',
      'activeWorkspaceExecutionHostId',
      'activeView',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    selectFrontTab
  )
}
