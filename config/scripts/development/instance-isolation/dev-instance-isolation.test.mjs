import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  dropInheritedDevInstanceEnv,
  resolveDevCliUserDataPath,
  resolveDevProfile,
  sameFilesystemPath,
  writeDevInstanceRecord
} from './dev-instance-isolation.mjs'

const projectDir = path.resolve(import.meta.dirname, '../../../..')
const nodeExecutable = process.env.ORCA_TEST_NODE_EXECUTABLE ?? process.execPath
const launcherFiles = [
  'config/scripts/development/launch/aie-launch-check.mjs',
  'src/shared/app-lifecycle/identity/aie-product.json',
  'config/scripts/development/launch/orca-dev.mjs',
  'config/scripts/development/launch/dev-cli-terminal-wrapper.mjs',
  'config/scripts/development/instance-isolation/dev-instance-isolation.mjs'
]

function expectedSharedProfile(homeEnv, platform = process.platform) {
  if (platform === 'darwin') {
    return path.join(homeEnv.HOME, 'Library', 'Application Support', 'loupist-aie-dev')
  }
  if (platform === 'win32') {
    return path.join(homeEnv.APPDATA, 'loupist-aie-dev')
  }
  return path.join(homeEnv.XDG_CONFIG_HOME, 'loupist-aie-dev')
}

function createFakeCheckout(root, name, { linkedWorktree = false } = {}) {
  const dir = path.join(root, name)
  for (const file of launcherFiles) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    copyFileSync(path.join(projectDir, file), path.join(dir, file))
  }
  if (linkedWorktree) {
    writeFileSync(path.join(dir, '.git'), 'gitdir: ../main/.git/worktrees/linked\n')
  }
  return {
    dir: realpathSync.native(dir),
    launcher: path.join(dir, 'config/scripts/development/launch/orca-dev.mjs')
  }
}

function baseProcessEnv(homeRoot) {
  const appData = path.join(homeRoot, 'AppData', 'Roaming')
  const xdgConfig = path.join(homeRoot, '.config')
  return {
    ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    ...(process.env.COMSPEC ? { COMSPEC: process.env.COMSPEC } : {}),
    ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
    ...(process.env.TMP ? { TMP: process.env.TMP } : {}),
    ORCA_BACKGROUND_LAUNCH: '1',
    HOME: homeRoot,
    USERPROFILE: homeRoot,
    APPDATA: appData,
    XDG_CONFIG_HOME: xdgConfig
  }
}

describe('dev-instance-isolation path equality and profile precedence', { timeout: 60_000 }, () => {
  let root
  let homeRoot
  let homeEnv
  let checkoutA
  let checkoutB
  let symlinkToA

  beforeAll(() => {
    root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'orca-dev-profile-precedence-')))
    homeRoot = path.join(root, 'home')
    mkdirSync(homeRoot, { recursive: true })
    homeEnv = baseProcessEnv(homeRoot)
    checkoutA = createFakeCheckout(root, 'checkout-a', { linkedWorktree: true })
    checkoutB = createFakeCheckout(root, 'checkout-b', { linkedWorktree: true })
    symlinkToA = path.join(root, 'checkout-a-link')
    symlinkSync(checkoutA.dir, symlinkToA, process.platform === 'win32' ? 'junction' : 'dir')
  })

  afterAll(() => {
    if (root) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('compares symlinks, platform win32 paths on POSIX, and case-insensitive paths canonically', () => {
    expect(sameFilesystemPath(symlinkToA, checkoutA.dir)).toBe(true)
    expect(sameFilesystemPath('C:\\Repo', 'c:\\repo\\', 'win32')).toBe(true)
    expect(sameFilesystemPath('C:/Repo/', 'c:\\repo', 'win32')).toBe(true)

    const caseDir = path.join(root, 'CaseDir')
    const lowerCaseDir = path.join(root, 'casedir')
    mkdirSync(caseDir, { recursive: true })
    if (existsSync(lowerCaseDir)) {
      expect(sameFilesystemPath(caseDir, lowerCaseDir)).toBe(true)
    }
  })

  it('recomputes worktree profiles and drops inherited paths even within a checkout', () => {
    const inherited = path.join(root, 'session-profile')
    const env = {
      ...homeEnv,
      ORCA_DEV_REPO_ROOT: checkoutA.dir,
      ORCA_DEV_BRANCH: 'feat/test',
      ORCA_DEV_INSTANCE_KEY: checkoutA.dir,
      ORCA_USER_DATA_PATH: inherited,
      ORCA_DEV_USER_DATA_PATH: `${inherited}${path.sep}`,
      LOUPIST_AIE_USER_DATA_PATH: inherited,
      ORCA_CLI_COMMAND: 'other',
      ORCA_APP_EXECUTABLE: 'other',
      ORCA_ENVIRONMENT: 'remote',
      ORCA_PAIRING_CODE: 'old',
      ORCA_REMOTE_PAIRING: 'old'
    }
    const same = { ...env }
    const a = resolveDevCliUserDataPath({ repoRoot: checkoutA.dir, env: same })
    expect(same).toEqual({
      ...homeEnv,
      ORCA_DEV_REPO_ROOT: checkoutA.dir,
      ORCA_DEV_BRANCH: 'feat/test',
      ORCA_DEV_INSTANCE_KEY: checkoutA.dir
    })
    expect(path.dirname(a)).toBe(
      path.join(path.dirname(expectedSharedProfile(homeEnv)), 'loupist-aie-dev-wt')
    )
    expect(path.basename(a)).toMatch(/^[a-f0-9]{10}$/)
    const other = { ...env }
    const b = resolveDevCliUserDataPath({ repoRoot: checkoutB.dir, env: other })
    expect(other).toEqual(homeEnv)
    expect(path.dirname(b)).toBe(path.dirname(a))
    expect(b).not.toBe(a)
    expect(
      resolveDevCliUserDataPath({
        repoRoot: checkoutA.dir,
        env: { ...env, ORCA_DEV_REPO_ROOT: symlinkToA }
      })
    ).toBe(a)
  })

  it('trusts only recorded modes, gives explicit modes priority and refuses invalid input', () => {
    const repoRoot = checkoutB.dir
    const outside = path.join(root, 'explicit-outside-session')
    const env = { ...homeEnv, ORCA_USER_DATA_PATH: outside, ORCA_DEV_USER_DATA_PATH: outside }
    writeDevInstanceRecord(repoRoot, { profile: 'shared', userData: outside })
    expect(resolveDevCliUserDataPath({ repoRoot, env: { ...env } })).toBe(
      expectedSharedProfile(homeEnv)
    )
    const worktree = resolveDevCliUserDataPath({
      repoRoot,
      env: { ...env, ORCA_DEV_PROFILE: 'worktree' }
    })
    expect(worktree).not.toBe(expectedSharedProfile(homeEnv))
    writeDevInstanceRecord(repoRoot, { profile: 'custom', userData: outside })
    expect(resolveDevCliUserDataPath({ repoRoot, env: { ...env } })).toBe(worktree)
    expect(
      resolveDevProfile({ repoRoot, env: { ...env, ORCA_DEV_PROFILE: 'shared' }, mode: 'worktree' })
    ).toEqual({ kind: 'worktree', userDataPath: worktree })
    expect(() =>
      resolveDevCliUserDataPath({ repoRoot, env: { ...env, ORCA_DEV_PROFILE: 'bogus' } })
    ).toThrow(/ORCA_DEV_PROFILE must be one of/)
    expect(() => dropInheritedDevInstanceEnv({ ...env, ORCA_E2E_HEADLESS: '1' }, repoRoot)).toThrow(
      /inherited E2E/
    )
  })

  it('rejects a symlink at the shared profile before touching its target', () => {
    const shared = expectedSharedProfile(homeEnv)
    mkdirSync(path.dirname(shared), { recursive: true })
    symlinkSync(checkoutA.dir, shared, process.platform === 'win32' ? 'junction' : 'dir')
    try {
      expect(() =>
        resolveDevProfile({ repoRoot: checkoutA.dir, env: homeEnv, mode: 'shared' })
      ).toThrow(/linked or invalid/)
    } finally {
      rmSync(shared)
    }
  })

  it('refuses dev CLI and desktop entry before profile creation or child startup', () => {
    const marker = path.join(root, 'child-started')
    const stub = path.join(checkoutA.dir, 'out', 'cli', 'index.js')
    mkdirSync(path.dirname(stub), { recursive: true })
    writeFileSync(stub, "require('node:fs').writeFileSync(process.env.TEST_MARKER, 'ran')")
    const runner = path.join(
      projectDir,
      'config/scripts/development/launch/run-electron-vite-dev.mjs'
    )
    for (const argv of [
      [checkoutA.launcher, 'status'],
      [checkoutA.launcher, 'serve'],
      [runner, '--shared-profile', '--help']
    ]) {
      const run = spawnSync(nodeExecutable, argv, {
        env: {
          ...homeEnv,
          ORCA_DEV_PROFILE: 'shared',
          TEST_MARKER: marker,
          ORCA_ELECTRON_VITE_CLI: stub,
          ORCA_VITE_CLI: stub
        },
        encoding: 'utf8'
      })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain('Loupist native launch is unavailable')
      expect(run.stdout).toBe('')
      expect(existsSync(marker)).toBe(false)
      expect(existsSync(expectedSharedProfile(homeEnv))).toBe(false)
    }
  })
})
