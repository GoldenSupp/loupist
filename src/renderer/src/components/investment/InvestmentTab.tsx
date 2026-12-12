import { ChartNoAxesCombined } from 'lucide-react'
import { useAppStore } from '@/store'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import SortableTab from '../tab-bar/terminal-tabs/SortableTab'
import type { SortableTabProps } from '../tab-bar/terminal-tabs/sortable-tab-props'
import type { TabBarItemActions } from '../tab-bar/model/use-tab-bar-item-actions'

type Props = Omit<
  SortableTabProps,
  'tab' | 'agent' | 'isExpanded' | 'onActivate' | 'onToggleExpand'
> & { item: Tab; actions: TabBarItemActions }

export function InvestmentTab({ item, actions, ...props }: Props) {
  return (
    <SortableTab
      {...props}
      tab={{
        id: item.id,
        worktreeId: item.worktreeId,
        title: item.label,
        customTitle: item.customLabel,
        color: item.color
      }}
      agent={null}
      isExpanded={false}
      onActivate={actions.activateFile}
      onClose={actions.closeFile}
      onSetCustomTitle={(id, label) => useAppStore.getState().setTabCustomLabel(id, label)}
      onSetTabColor={(id, color) => useAppStore.getState().setUnifiedTabColor(id, color)}
      onToggleExpand={() => {}}
      canSplitTerminal={false}
      identityIcon={<ChartNoAxesCombined className="size-3.5" />}
    />
  )
}
