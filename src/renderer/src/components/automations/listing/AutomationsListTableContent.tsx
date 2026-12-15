import React from 'react'
import type {
  ExternalAutomationAction,
  ExternalAutomationJob,
  ExternalAutomationManager
} from '../../../../../shared/automations/external/external-automation'
import type { SshConnectionState } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import type { AutomationPaneTab } from '../automation-page-state'
import type { AutomationHostRecoveryAction } from '../hosts/automation-host-status-descriptors'
import type { ExternalAutomationScope } from '../external/external-automation-scope-client'
import { AutomationListLocalRow, type AutomationListLocalRowProps } from './AutomationListLocalRow'
import { AutomationListExternalRow } from './AutomationListExternalRow'
import { AutomationListEmptyView } from './AutomationListEmptyView'
import type { AutomationListEmptyStateInput } from './automation-list-empty-state'
import { AutomationListTableHeader } from './AutomationListTableHeader'
import { AutomationListGroupSection } from './AutomationListGroupSection'
import type { AutomationListGroup } from './automation-list-groups'
import type { AutomationListSort, AutomationListSortField } from './automation-list-view'
import { LIST_TABLE_SCROLL_EDGE_SENTINEL_CLASS } from '@/lib/list-interaction/list-table-layout'

export function AutomationsListTableContent({
  hasFilteredListItems,
  hasPrograms,
  emptyStateKind,
  emptyStateInput,
  sentinelRef,
  listSort,
  onListSortChange,
  showHost,
  scrolledUnder,
  groups,
  rowProps,
  selectedExternalKey,
  relativeNow,
  sshConnectionStates,
  externalActionKey,
  selectAutomationRow,
  selectExternalKey,
  setActivePaneTab,
  onOpenDetail,
  requestExternalAction,
  onRecoverHost
}: {
  hasFilteredListItems: boolean
  hasPrograms: boolean
  emptyStateKind: string
  emptyStateInput: AutomationListEmptyStateInput
  sentinelRef: React.RefObject<HTMLDivElement | null>
  listSort: AutomationListSort | null
  onListSortChange: (field: AutomationListSortField) => void
  showHost: boolean
  scrolledUnder: boolean
  groups: readonly AutomationListGroup[]
  rowProps: Omit<AutomationListLocalRowProps, 'row'>
  selectedExternalKey: string | null
  relativeNow: number
  sshConnectionStates: ReadonlyMap<string, Pick<SshConnectionState, 'status'>>
  externalActionKey: string | null
  selectAutomationRow: (rowKey: string | null) => void
  selectExternalKey: (externalKey: string | null) => void
  setActivePaneTab: (tab: AutomationPaneTab) => void
  onOpenDetail: () => void
  requestExternalAction: (
    manager: ExternalAutomationManager,
    job: ExternalAutomationJob,
    action: ExternalAutomationAction,
    scope: ExternalAutomationScope
  ) => void
  onRecoverHost: (action: AutomationHostRecoveryAction) => void
}): React.JSX.Element {
  return (
    <>
      <div ref={sentinelRef} aria-hidden className={LIST_TABLE_SCROLL_EDGE_SENTINEL_CLASS} />
      {hasFilteredListItems ? (
        <div className="min-w-full w-fit">
          <AutomationListTableHeader
            sort={listSort}
            onSort={onListSortChange}
            showHost={showHost}
            scrolledUnder={scrolledUnder}
          />
          {groups.map((group, groupIndex) => (
            <AutomationListGroupSection
              key={group.id}
              group={group}
              isFirst={groupIndex === 0}
              renderItem={(item) =>
                item.kind === 'local' ? (
                  <AutomationListLocalRow key={item.id} {...rowProps} row={item.row} />
                ) : (
                  <AutomationListExternalRow
                    key={item.id}
                    entry={item.entry}
                    showHost={showHost}
                    selectedExternalKey={selectedExternalKey}
                    relativeNow={relativeNow}
                    sshConnectionStates={sshConnectionStates}
                    externalActionKey={externalActionKey}
                    onSelect={(entryKey) => {
                      selectAutomationRow(null)
                      selectExternalKey(entryKey)
                      setActivePaneTab('overview')
                      onOpenDetail()
                    }}
                    onRequestAction={requestExternalAction}
                  />
                )
              }
            />
          ))}
        </div>
      ) : hasPrograms && emptyStateKind === 'all-hosts-empty' ? null : (
        <AutomationListEmptyView
          {...emptyStateInput}
          onRecover={(action) => onRecoverHost(action)}
        />
      )}
    </>
  )
}
