import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store'
import {
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth,
  RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA,
  RIGHT_SIDEBAR_MIN_WIDTH
} from './right-sidebar-width'

// Clamp persisted widths to the current window so resized/hydrated sidebars cannot cover editor/terminal content.
export function useSidebarViewport(
  leftWidth: number,
  rightWidth: number,
  activityBarWidth: number,
  rightOpen: boolean,
  capture: boolean
) {
  const viewport = useWindowWidth()
  const available = viewport === null ? null : viewport - (capture ? 0 : leftWidth)
  const wasOpen = useRef(rightOpen)
  useLayoutEffect(() => {
    const opening = rightOpen && !wasOpen.current
    wasOpen.current = rightOpen
    if (
      !rightOpen ||
      capture ||
      available === null ||
      available >= activityBarWidth + RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA + RIGHT_SIDEBAR_MIN_WIDTH
    ) {
      return
    }
    // Keep the panel the user just opened. Resizing alone never overwrites preferred widths.
    const state = useAppStore.getState()
    if (state.sidebarOpen && leftWidth > 0) {
      if (opening) {
        state.setSidebarOpen(false)
      } else {
        state.setRightSidebarOpen(false)
      }
    }
  }, [activityBarWidth, available, capture, leftWidth, rightOpen])
  return {
    maxWidth: computeMaxRightSidebarPanelWidth(available, activityBarWidth),
    renderedRightSidebarWidth: clampRightSidebarPanelWidth(rightWidth, available, activityBarWidth)
  }
}

function useWindowWidth(): number | null {
  const [windowWidth, setWindowWidth] = useState(() => getWindowWidth())

  useEffect(() => {
    function update(): void {
      setWindowWidth(getWindowWidth())
    }
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  return windowWidth
}

function getWindowWidth(): number | null {
  if (typeof window === 'undefined' || !Number.isFinite(window.innerWidth)) {
    return null
  }
  return window.innerWidth
}
