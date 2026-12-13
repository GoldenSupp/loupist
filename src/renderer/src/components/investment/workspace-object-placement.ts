import type {
  Tab,
  TabGroup,
  TabGroupLayoutNode
} from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { findNeighbor } from '@/lib/links/placement/adjacent-link-open-group'
import { parseInvestmentEntityId } from './workspace-object-ref'

type LayoutRect = { left: number; top: number; right: number; bottom: number }

export function collectLeafRects(
  node: TabGroupLayoutNode | undefined,
  rect: LayoutRect = { left: 0, top: 0, right: 1, bottom: 1 },
  out = new Map<string, LayoutRect>()
): Map<string, LayoutRect> {
  if (!node) {
    return out
  }
  if (node.type === 'leaf') {
    out.set(node.groupId, rect)
    return out
  }
  const ratio =
    typeof node.ratio === 'number' &&
    Number.isFinite(node.ratio) &&
    node.ratio > 0 &&
    node.ratio < 1
      ? node.ratio
      : 0.5
  if (node.direction === 'horizontal') {
    const split = rect.left + (rect.right - rect.left) * ratio
    collectLeafRects(node.first, { ...rect, right: split }, out)
    collectLeafRects(node.second, { ...rect, left: split }, out)
  } else {
    const split = rect.top + (rect.bottom - rect.top) * ratio
    collectLeafRects(node.first, { ...rect, bottom: split }, out)
    collectLeafRects(node.second, { ...rect, top: split }, out)
  }
  return out
}

export function isProtectedRevealTargetTab(
  tab: Tab | undefined,
  dirtyFileIds: ReadonlySet<string>
): boolean {
  if (!tab) {
    return false
  }
  if (tab.isPinned) {
    return true
  }
  if (tab.contentType === 'editor' && dirtyFileIds.has(tab.entityId)) {
    return true
  }
  if (tab.contentType === 'investment') {
    const parsed = parseInvestmentEntityId(tab.entityId)
    if (parsed?.ref.kind === 'portfolio' || parsed?.ref.kind === 'world') {
      return true
    }
  }
  return false
}

export function findSafeAdjacentRevealGroup(params: {
  groups: readonly TabGroup[]
  tabs: readonly Tab[]
  layout: TabGroupLayoutNode | undefined
  dirtyFileIds: ReadonlySet<string>
  agentRevealedTabIds: ReadonlySet<string>
  sourceGroupId: string
}): { groupId: string } | null {
  const { groups, tabs, layout, dirtyFileIds, agentRevealedTabIds, sourceGroupId } = params
  const rects = collectLeafRects(layout)
  const sourceRect = rects.get(sourceGroupId)
  if (!sourceRect) {
    return null
  }
  const adjacentGroups = groups.filter((group) => {
    if (group.id === sourceGroupId) {
      return false
    }
    const targetRect = rects.get(group.id)
    return targetRect ? findNeighbor(sourceRect, targetRect) !== null : false
  })
  const emptyNeighbor = adjacentGroups.find((group) => !group.activeTabId)
  if (emptyNeighbor) {
    return { groupId: emptyNeighbor.id }
  }
  for (const group of adjacentGroups) {
    const activeTab = tabs.find((tab) => tab.id === group.activeTabId)
    if (
      activeTab &&
      agentRevealedTabIds.has(activeTab.id) &&
      !isProtectedRevealTargetTab(activeTab, dirtyFileIds)
    ) {
      return { groupId: group.id }
    }
  }
  return null
}
