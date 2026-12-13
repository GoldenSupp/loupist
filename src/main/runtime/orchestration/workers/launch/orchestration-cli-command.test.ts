import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getAppEnvironment,
  hasAppEnvironment,
  setAppEnvironment,
  type AppEnvironment
} from '../../../../../shared/app-lifecycle/app-environment'
import {
  localOrchestrationCliCommand,
  resolveTerminalOrchestrationCliCommand
} from './orchestration-cli-command'

const APP_ENV_SLOT = Symbol.for('orca.host.appEnvironment')
let originalAppEnv: AppEnvironment | null = null

beforeEach(() => {
  originalAppEnv = hasAppEnvironment() ? getAppEnvironment() : null
})

afterEach(() => {
  if (originalAppEnv) {
    setAppEnvironment(originalAppEnv)
  } else {
    Reflect.deleteProperty(globalThis, APP_ENV_SLOT)
  }
})

describe('orchestration CLI command resolution', () => {
  it('resolves the same launcher across local, SSH and WSL hosts', () => {
    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        hostPlatform: 'linux',
        skipLinuxRename: false
      })
    ).toBe('loupist')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        hostPlatform: 'linux',
        skipLinuxRename: true
      })
    ).toBe('loupist')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: 'ssh-host-1',
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        hostPlatform: 'linux',
        skipLinuxRename: false
      })
    ).toBe('loupist')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        runtimeCliCommand: 'loupist-dev',
        hostPlatform: 'linux',
        skipLinuxRename: false
      })
    ).toBe('loupist-dev')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/Users/alice/repo',
        hostPlatform: 'darwin'
      })
    ).toBe('loupist')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: true,
        worktreeId: 'repo::\\\\wsl.localhost\\Ubuntu\\home\\alice\\repo',
        hostPlatform: 'win32'
      })
    ).toBe('loupist')

    const baseAppEnv: AppEnvironment = originalAppEnv ?? {
      getPath: () => '/tmp',
      getAppPath: () => '/tmp',
      getVersion: () => '0.0.0-test',
      isPackaged: () => true,
      onWillQuit: () => {},
      exit: () => {},
      getAppMetrics: () => []
    }

    setAppEnvironment({
      ...baseAppEnv,
      isPackaged: () => true,
      getCliLauncherPath: () => null
    })
    expect(localOrchestrationCliCommand('linux')).toBe('loupist')

    setAppEnvironment({
      ...baseAppEnv,
      isPackaged: () => true,
      getCliLauncherPath: () => '/usr/local/bin/loupist'
    })
    expect(localOrchestrationCliCommand('linux')).toBe('loupist')
  })
})
