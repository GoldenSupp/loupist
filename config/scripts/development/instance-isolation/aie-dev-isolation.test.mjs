import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  resolveDevCliUserDataPath,
  resolveDevProfile,
  writeDevInstanceRecord
} from './dev-instance-isolation.mjs'
import { prepareDevCliTerminalWrappers } from '../launch/dev-cli-terminal-wrapper.mjs'

let root
let env
let repoRoot
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aie-dev-'))
  repoRoot = join(root, 'checkout')
  mkdirSync(repoRoot)
  env = { HOME: root, USERPROFILE: root, APPDATA: root, XDG_CONFIG_HOME: root }
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('recomputes the profile before following a stale checkout record or inherited executable', () => {
  const old = join(root, 'Loupist')
  mkdirSync(old)
  writeDevInstanceRecord(repoRoot, { profile: 'shared', userData: old })
  Object.assign(env, {
    ORCA_USER_DATA_PATH: old,
    ORCA_DEV_USER_DATA_PATH: old,
    ORCA_DEV_REPO_ROOT: old,
    ORCA_APP_EXECUTABLE: join(old, 'Orca'),
    LOUPIST_AIE_CLI_ELECTRON_EXECUTABLE: join(old, 'Orca'),
    LOUPIST_AIE_OPEN_COMMAND: 'other',
    ORCA_PAIRING_CODE: 'other',
    ORCA_ENVIRONMENT: 'other',
    ORCA_ELECTRON_VITE_CLI: 'other',
    ORCA_CLI_COMMAND: join(old, 'orca'),
    ORCA_OPEN_COMMAND: 'orca open'
  })
  expect(resolveDevCliUserDataPath({ repoRoot, env, platform: 'linux' })).toBe(
    join(root, 'loupist-aie-dev')
  )
  expect(env).toEqual({ HOME: root, USERPROFILE: root, APPDATA: root, XDG_CONFIG_HOME: root })
  expect(readdirSync(old)).toEqual([])
})

it('rejects a worktree parent that links into another application before creating a profile', () => {
  const old = join(root, '.orca')
  mkdirSync(old)
  symlinkSync(old, join(root, 'loupist-aie-dev-wt'), 'junction')
  expect(() => resolveDevProfile({ repoRoot, env, mode: 'worktree', platform: 'linux' })).toThrow(
    /linked/
  )
  expect(readdirSync(old)).toEqual([])
})

it('refuses missing CLI targets and linked launcher directories before writing', () => {
  const { userDataPath } = resolveDevProfile({ repoRoot, env })
  const prepare = () =>
    prepareDevCliTerminalWrappers({
      repoRoot,
      userDataPath,
      electronExecutable: join(repoRoot, 'electron')
    })
  expect(prepare).toThrow(/compiled/)
  const legacy = join(root, 'legacy')
  mkdirSync(legacy)
  mkdirSync(join(repoRoot, 'out', 'cli'), { recursive: true })
  writeFileSync(join(repoRoot, 'out', 'cli', 'index.js'), 'fixture')
  mkdirSync(userDataPath, { recursive: true })
  symlinkSync(legacy, join(userDataPath, 'cli'), 'junction')
  expect(prepare).toThrow(/linked/)
  expect(readdirSync(legacy)).toEqual([])
})

it.each(['darwin', 'linux', 'win32'])(
  'writes only AIE shims for %s without replacing an existing command',
  (platform) => {
    const { userDataPath } = resolveDevProfile({ repoRoot, env, platform })
    const bin = join(userDataPath, 'cli', 'bin')
    mkdirSync(bin, { recursive: true })
    const suffix = platform === 'win32' ? '.cmd' : ''
    const original = join(bin, 'orca-dev' + suffix)
    writeFileSync(original, 'other installation')
    mkdirSync(join(repoRoot, 'out', 'cli'), { recursive: true })
    writeFileSync(join(repoRoot, 'out', 'cli', 'index.js'), 'fixture')
    const { binDir } = prepareDevCliTerminalWrappers({
      repoRoot,
      userDataPath,
      platform,
      electronExecutable: join(repoRoot, 'electron')
    })
    expect(binDir).toBe(bin)
    expect(readdirSync(join(repoRoot, 'out'))).toEqual(['cli'])
    expect(readdirSync(bin).sort()).toEqual(
      ['loupist-aie-dev' + suffix, 'loupist-aie' + suffix, 'orca-dev' + suffix].sort()
    )
    expect(readFileSync(original, 'utf8')).toBe('other installation')
  }
)

it('blocks the launch preflight before any configured seed can run', async () => {
  await expect(import('../launch/aie-launch-check.mjs')).rejects.toThrow(
    /native launch is unavailable/
  )
})
