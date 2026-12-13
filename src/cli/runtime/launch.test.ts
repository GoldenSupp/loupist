import type * as ChildProcess from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

const spawnMock = vi.hoisted(() =>
  vi.fn((_command: string, _args: string[], _options: { env?: NodeJS.ProcessEnv }) => ({
    once: vi.fn(),
    unref: vi.fn()
  }))
)
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcess>()),
  spawn: spawnMock
}))

import { launchOrcaApp } from './launch'

describe('launchOrcaApp', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    spawnMock.mockClear()
  })

  it('keeps the WSL bridge caller context out of the app and its terminals', () => {
    const home = join(tmpdir(), 'launch-home')
    for (const name of ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME']) {
      vi.stubEnv(name, home)
    }
    for (const name of [
      'LOUPIST_AIE_OPEN_COMMAND',
      'LOUPIST_AIE_USER_DATA_PATH',
      'LOUPIST_AIE_SERVER_DATA_PATH',
      'ORCA_DEV_CLI_INVOCATION',
      'ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT'
    ]) {
      vi.stubEnv(name, undefined)
    }
    const appData =
      process.platform === 'darwin' ? join(home, 'Library', 'Application Support') : home
    const profile = join(appData, 'loupist-desktop')
    vi.stubEnv('ORCA_APP_EXECUTABLE', '/opt/orca/orca')
    vi.stubEnv('ORCA_USER_DATA_PATH', '/tmp/orca-launch-test-profile')
    vi.stubEnv('ORCA_CLI_CWD', '/home/me/repo')
    vi.stubEnv('ORCA_CLI_WSL_DISTRO', 'Ubuntu')

    launchOrcaApp()

    expect(spawnMock).toHaveBeenCalledTimes(1)
    const { env } = spawnMock.mock.calls[0][2]
    expect(env).not.toHaveProperty('ORCA_CLI_CWD')
    expect(env).not.toHaveProperty('ORCA_CLI_WSL_DISTRO')
    expect(env?.ORCA_USER_DATA_PATH).toBe(profile)
    expect(env?.LOUPIST_AIE_USER_DATA_PATH).toBe(profile)
    expect(spawnMock.mock.calls[0][1]).toContain(`--user-data-dir=${profile}`)
  })

  it('refuses a server pin before spawning', () => {
    vi.stubEnv('LOUPIST_AIE_OPEN_COMMAND', undefined)
    vi.stubEnv('LOUPIST_AIE_SERVER_DATA_PATH', join(tmpdir(), 'loupist-server'))
    expect(launchOrcaApp).toThrow('server-only Loupist CLI identity')
    expect(spawnMock).not.toHaveBeenCalled()
  })
})
