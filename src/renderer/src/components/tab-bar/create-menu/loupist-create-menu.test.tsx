// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { i18n } from '@/i18n/i18n'
import ko from '@/i18n/locales/ko.json'
import { useAppStore } from '@/store'
import { TabBarWorkspaceObjectMenuItems } from '../../investment/TabBarWorkspaceObjectMenuItems'
import { TabBarStaticCreateMenu } from './tab-bar-static-create-menu'
import { buildTabCreateMenuOptions } from './tab-create-menu-options'

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
  await i18n.changeLanguage('en')
})

it('omits unsupported mobile actions and shares Korean research labels with search', async () => {
  vi.stubGlobal('api', { ui: { setShortcutRecorderFocused() {} } })
  i18n.addResourceBundle('ko', 'translation', ko)
  await i18n.changeLanguage('ko')
  useAppStore.setState({ activeWorktreeId: 'workspace' })
  const view = render(
    <TooltipProvider>
      <DropdownMenu open>
        <DropdownMenuContent>
          <TabBarStaticCreateMenu
            groupId="group"
            terminalOnly={false}
            managedBrowserCreationEnabled
            mobileEmulatorCreationEnabled
            mobileEmulatorEnabled
            workspaceHasSimulatorTab={false}
            showMobileEmulatorIntroCallout={false}
            windowsShellEntries={undefined}
            shellLaunchTarget={(shell) => shell}
            queueNewActiveTerminalFocusAfterNewTabMenuClose={() => {}}
            props={{
              onNewTerminalTab() {},
              onNewBrowserTab() {},
              onNewSimulatorTab() {},
              onNewFileTab() {}
            }}
          />
          <TabBarWorkspaceObjectMenuItems groupId="group" />
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  )
  expect(view.getByText('리서치')).toBeTruthy()
  expect(view.baseElement.querySelector('.lucide-globe')).toBeTruthy()
  expect(view.baseElement.querySelector('.lucide-smartphone')).toBeNull()
  const options = buildTabCreateMenuOptions({
    terminalOnly: false,
    hasSimulator: true,
    simulatorIsGoTo: false,
    hasNewBrowser: true,
    hasNewMarkdown: true,
    hasOpenMarkdown: false
  })
  expect(options.some((option) => option.kind === 'new-simulator')).toBe(false)
  const labels = options
    .filter((option) => option.id.startsWith('open-'))
    .map((option) => option.label)
  expect(labels).toEqual(['차트 열기', 'World', '지식', '포트폴리오', '관심 자산'])
  for (const label of labels) {
    expect(view.getByText(label)).toBeTruthy()
  }
})
