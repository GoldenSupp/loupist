import { afterEach, expect, it, vi } from 'vitest'
import { admitDesktop } from '../../../build-plugins/mac-local-bootstrap'

const switches = vi.hoisted(() => new Set<string>())
vi.mock('electron', () => ({
  app: {
    getPath: () => '/home/test',
    isReady: () => false,
    setPath() {},
    setAppLogsPath() {},
    once() {},
    commandLine: { appendSwitch: (name: string) => switches.add(name) }
  }
}))
vi.mock('node:os', () => ({
  homedir: () => '/home/test',
  userInfo: () => ({ homedir: '/home/test', uid: 501 })
}))
vi.mock('../../../../src/main/startup/profile-startup/mac-local-admission', () => ({
  checkMacLocalBundle() {},
  checkMacLocalProfile() {}
}))
vi.mock(
  import('../../../../src/main/startup/profile-startup/mac-local-profile'),
  async (original) => {
    const profile = await original()
    return {
      ...profile,
      prepareLocalProfile: async (home, _uid, background) => profile.localPaths(home, background)
    }
  }
)

afterEach(() => {
  vi.unstubAllGlobals()
  switches.clear()
})

it('isolates the Finder launch from the macOS login keychain before ready', async () => {
  vi.stubGlobal('process', {
    env: {},
    argv: ['Loupist'],
    execArgv: [],
    getuid: () => 501,
    geteuid: () => 501,
    chdir() {}
  })
  await admitDesktop()
  expect(switches.has('use-mock-keychain')).toBe(true)
})
