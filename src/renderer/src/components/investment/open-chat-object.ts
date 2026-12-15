import { openMcpServersSettings } from '../settings/navigation/open-mcp-servers-settings'
import { useAppStore } from '@/store'
import { parseLoupistObjectLink } from '../../../../shared/loupist/object-link'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { resolveInvestmentContextSnapshot } from './investment-context'
import { investmentSessionTabs } from './investment-sessions'
import { openWorkspaceObject } from './workspace-object-opener'
import { defaultChartRef, type WorkspaceObjectRef } from './workspace-object-ref'
import { openWorkspaceAutomations } from '../automations/open-workspace-automations'

type Source = {
  worktreeId: string
  runtimeEnvironmentId: string | null
  sourceTabId?: string
}

export function openChatObject(url: string, source: Source): boolean {
  const link = parseLoupistObjectLink(url)
  const state = useAppStore.getState()
  const scope = resolveInvestmentContextSnapshot(state)
  if (
    !link ||
    !scope ||
    scope.workspace !== source.worktreeId ||
    !source.sourceTabId ||
    (source.runtimeEnvironmentId
      ? toRuntimeExecutionHostId(source.runtimeEnvironmentId) !== scope.host
      : scope.host.startsWith('runtime:'))
  ) {
    return false
  }
  const tab = investmentSessionTabs(state, scope).find(
    (item) => item.id === source.sourceTabId || item.entityId === source.sourceTabId
  )
  if (
    !tab ||
    !state.groupsByWorktree[scope.workspace]?.some(
      (group) => group.id === tab.groupId && group.activeTabId === tab.id
    )
  ) {
    return false
  }

  let ref: WorkspaceObjectRef
  switch (link.kind) {
    case 'mcp':
      if (!source.runtimeEnvironmentId && scope.host !== 'local') {
        return false
      }
      openMcpServersSettings(
        source.runtimeEnvironmentId
          ? { kind: 'environment', environmentId: source.runtimeEnvironmentId }
          : { kind: 'local' },
        link.id
      )
      return true
    case 'automations':
      openWorkspaceAutomations(
        link.id ? { page: 'detail', automationId: link.id, hostId: scope.host } : { page: 'list' }
      )
      return true
    case 'programs':
      if (scope.host !== 'local' || scope.kind !== 'project') {
        return false
      }
      openWorkspaceAutomations({
        page: 'list',
        programs: { workspace: scope.workspace, id: link.id }
      })
      return true
    case 'chart':
      ref = link.id
        ? { kind: link.kind, objectId: link.id, revision: link.revision }
        : defaultChartRef()
      break
    case 'knowledge':
      ref = { kind: link.kind, objectId: link.kind }
      break
    case 'world':
      ref = {
        kind: link.kind,
        objectId: link.id ?? link.kind,
        viewId: link.id ? 'entity' : link.graph ? 'graph' : undefined
      }
      break
    case 'lens':
    case 'portfolio':
    case 'watchlist':
      ref = {
        kind: link.kind,
        objectId: link.id ?? link.kind,
        viewId: link.id ? 'selection' : undefined
      }
      break
  }
  const result = openWorkspaceObject(scope, ref, 'focus', {
    kind: 'user',
    targetGroupId: tab.groupId
  })
  return result.status === 'opened' || result.status === 'reused'
}
