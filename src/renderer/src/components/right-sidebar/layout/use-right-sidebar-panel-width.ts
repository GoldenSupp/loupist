import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { selectLeftColumnWidth } from '@/components/app-rail/app-rail-layout'
import { selectRightSidebarActivityBarWidth } from './right-sidebar-width'
import { useSidebarViewport } from './use-window-width'

/** The widest the panel may be now, and the width to draw. The saved width is not changed. */
export function useRightSidebarPanelWidth(): { maxWidth: number; renderedWidth: number } {
  const rightOpen = useAppStoreKey('rightSidebarOpen')
  const savedWidth = useAppStoreKey('rightSidebarWidth')
  // `orca plugin shot --width` sizes the panel for one capture, so it may cover the left column.
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const leftWidth = useAppStore(selectLeftColumnWidth)
  const activityBarWidth = useAppStoreKey('activityBarPosition', (activityBarPosition) =>
    selectRightSidebarActivityBarWidth({ activityBarPosition })
  )
  return useSidebarViewport(
    leftWidth,
    captureWidth ?? savedWidth,
    activityBarWidth,
    rightOpen,
    captureWidth !== null
  )
}
