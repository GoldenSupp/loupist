import { useAppStore } from '@/store'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import { useInvestmentContext, type Context } from './investment-context'
import { workspaceKey } from './investment-state'
import { WorkspaceObjectTree } from './WorkspaceObjectTree'

type Props = { kind: Context['kind']; onOpen: () => void }

export default function InvestmentSidebar({ kind, onOpen }: Props) {
  const scope = useInvestmentContext(true)
  const hidden = useAppStore((state) => kind === 'bot' && state.collapsedGroups.has(BOTS_GROUP_KEY))
  return !hidden && scope?.kind === kind ? (
    <WorkspaceObjectTree
      key={workspaceKey(scope)}
      scope={scope}
      onOpen={() => {
        const state = useAppStore.getState()
        if (state.activeView === 'automations') {
          state.closeAutomationsPage()
        }
        onOpen()
      }}
    />
  ) : null
}
