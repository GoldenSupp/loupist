import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'
import { getDefaultRightSidebarActivityItems } from './right-sidebar-default-activity-items'
import { getVisibleRightSidebarActivityItems } from './right-sidebar-activity-visibility'

function buildDefaultItems() {
  return getDefaultRightSidebarActivityItems({
    t: translate,
    explorerShortcut: '⌘B',
    sourceControlShortcut: '⌃G',
    checksShortcut: '⌃K',
    portsShortcut: '⌃P'
  })
}

describe('right sidebar research vs quant chrome folding', () => {
  it('hides dev-only chrome on pure non-Git research workspaces while surfacing Source details and Watchlist', () => {
    const visibleIds = getVisibleRightSidebarActivityItems(buildDefaultItems(), {
      isFolder: true,
      isFolderWorkspace: false,
      hasRemoteHost: false,
      isBot: false,
      isPureResearchWorkspace: true,
      showDevTools: false
    }).map((item) => item.id)

    expect(visibleIds).toEqual(['source-details', 'watchlist', 'vault'])
  })

  it('restores dev tools when explicitly opened or when workspace is a Git repo', () => {
    const toggledIds = getVisibleRightSidebarActivityItems(buildDefaultItems(), {
      isFolder: true,
      isFolderWorkspace: false,
      hasRemoteHost: false,
      isBot: false,
      isPureResearchWorkspace: true,
      showDevTools: true
    }).map((item) => item.id)

    expect(toggledIds).toContain('explorer')

    const gitIds = getVisibleRightSidebarActivityItems(buildDefaultItems(), {
      isFolder: false,
      isFolderWorkspace: false,
      hasRemoteHost: false,
      isBot: false,
      isPureResearchWorkspace: false,
      showDevTools: false
    }).map((item) => item.id)

    expect(gitIds.slice(0, 4)).toEqual(['explorer', 'vault', 'source-control', 'checks'])
    expect(gitIds).toContain('source-details')
    expect(gitIds).toContain('watchlist')
  })
})
