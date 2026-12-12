import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { aieAppData, aieProfilePath } from '../../../shared/app-lifecycle/identity/aie-profile'
import { assertAieNativeLaunch } from '../../../shared/app-lifecycle/launch/aie-native-launch'
import { getDefaultUserDataPath, tryReadMetadata } from '../../../cli/runtime/profile/metadata'
import { resolveLaunchUserDataPath } from '../../../cli/runtime/profile/launch-user-data-path'
import { getRuntimeMetadataPath } from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { resolveUserDataPath } from '../../orcad/host-runtime/orcad-app-paths'
import { createEncryptedApiKeyFileStore } from '../../credentials/encrypted-api-key-file-store'
import { getWorkspaceTokenDir } from '../../linear/accounts/linear-credential-paths'
import { getDevInstanceIdentity } from './dev-instance-identity'
import {
  createRuntimeTransportMetadata,
  RUNTIME_SOCKET_NAME_REGEX
} from '../../runtime/rpc/server/runtime-rpc-socket-metadata'
import { loadUpdaterService, getLoadedUpdateStatus } from '../../updater/updater-service-slot'
import {
  checkRemoteServerUpdater,
  getRemoteServerUpdaterSnapshot
} from '../../runtime/hosts/management/remote-server-updater'
import { resolveBunAotTarget } from '../../runtime/bun-aot-runtime-download'

import {
  getOrcaCloudAuthConfig,
  isOrcaCloudDevAuthEnabled
} from '../../orca-profiles/cloud-auth/profile-cloud-auth-config'
import { skillShareIdFromArguments } from '../../../shared/skills/sharing/skill-share-link'

// Exercise the bare CLI fallback even under the desktop test harness.
vi.mock('../../../shared/app-lifecycle/app-environment', () => ({ hasAppEnvironment: () => false }))
vi.mock('../../orca-profiles/managed-policy/managed-policy-state', () => ({
  isDeviceManaged: () => false
}))

let home: string
let appData: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'aie-profile-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'))
  vi.stubEnv('APPDATA', join(home, 'AppData', 'Roaming'))
  for (const key of [
    'LOUPIST_AIE_USER_DATA_PATH',
    'LOUPIST_AIE_SERVER_DATA_PATH',
    'ORCA_DEV_CLI_INVOCATION',
    'ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT'
  ]) {
    vi.stubEnv(key, undefined)
  }
  appData = aieAppData()
  mkdirSync(appData, { recursive: true })
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it('starts from empty AIE roots regardless of prior Orca and Loupist profile inputs', async () => {
  const old = join(appData, 'Loupist')
  mkdirSync(old)
  writeFileSync(join(old, 'state.db'), 'unreadable legacy data')
  vi.stubEnv('ORCA_USER_DATA_PATH', old)
  vi.stubEnv('ORCA_USER_DATA', join(home, '.orca'))
  vi.stubEnv('ORCA_DEV_USER_DATA_PATH', join(appData, 'orca-dev'))
  const desktop = join(appData, 'loupist-aie')
  expect(getDefaultUserDataPath()).toBe(desktop)
  expect(resolveLaunchUserDataPath()).toBe(desktop)
  expect(await resolveUserDataPath()).toBe(join(appData, 'loupist-aie-server'))
  expect(await getWorkspaceTokenDir()).toBe(join(desktop, 'credentials', 'linear-tokens'))
  vi.stubEnv('ORCA_DEV_CLI_INVOCATION', '1')
  expect(getDefaultUserDataPath()).toBe(join(appData, 'loupist-aie-dev'))
  expect(resolveLaunchUserDataPath()).toBe(getDefaultUserDataPath())
  expect(readdirSync(appData)).toEqual(['Loupist'])
  expect(readdirSync(old)).toEqual(['state.db'])
})

it('refuses a foreign override, an escaping worktree profile and a linked root', async () => {
  const old = join(appData, 'orca')
  mkdirSync(old)
  vi.stubEnv('LOUPIST_AIE_USER_DATA_PATH', old)
  expect(() => getDefaultUserDataPath()).toThrow(/outside/)
  await expect(
    aieProfilePath(appData, 'dev', join(appData, 'loupist-aie-dev-wt', '..', 'orca'))
  ).rejects.toThrow(/outside/)
  const root = join(appData, 'loupist-aie-dev-wt')
  const worktree = join(root, '0123456789')
  expect(await aieProfilePath(appData, 'dev', worktree)).toBe(worktree)
  symlinkSync(old, root, 'junction')
  await expect(aieProfilePath(appData, 'dev', worktree)).rejects.toThrow(/linked/)
  vi.stubEnv('ORCA_DEV_CLI_INVOCATION', '1')
  vi.stubEnv('LOUPIST_AIE_USER_DATA_PATH', worktree)
  vi.stubEnv('ORCA_USER_DATA_PATH', worktree)
  expect(() => resolveLaunchUserDataPath()).toThrow(/linked/)
})

it('does not discover Orca metadata or sweep its sockets', () => {
  writeFileSync(join(home, 'orca-runtime.json'), '{"pid":1}')
  expect(tryReadMetadata(home)).toBeNull()
  writeFileSync(getRuntimeMetadataPath(home), '{"pid":2}')
  expect(tryReadMetadata(home)?.pid).toBe(2)
  expect(RUNTIME_SOCKET_NAME_REGEX.test('o-123-abcd.sock')).toBe(false)
  const socket = createRuntimeTransportMetadata(home, 123, 'darwin', 'abcd')
  expect(basename(socket.endpoint)).toBe('aie-123-abcd.sock')
  expect(RUNTIME_SOCKET_NAME_REGEX.test(basename(socket.endpoint))).toBe(true)
  expect(createRuntimeTransportMetadata(home, 123, 'win32', 'abcd').endpoint).toBe(
    '\\\\.\\pipe\\loupist-aie-123-abcd'
  )
  if (process.getuid) {
    expect(createRuntimeTransportMetadata(home.repeat(20), 123, 'darwin').endpoint).toMatch(
      /^\/tmp\/\.loupist-aie-daemon-/
    )
  }
})

it('pins a distinct pre-ready Keychain name across branch identities', () => {
  const a = getDevInstanceIdentity(true, { ORCA_DEV_REPO_ROOT: join(home, 'a') })
  const b = getDevInstanceIdentity(true, { ORCA_DEV_REPO_ROOT: join(home, 'b') })
  expect(a.appName).toBe('Loupist AIE Dev')
  expect(b.appName).toBe(a.appName)
  expect(b.appUserModelId).not.toBe(a.appUserModelId)
  expect(getDevInstanceIdentity(false).appName).toBe('Loupist AIE')
})

it('blocks native startup and release access even with inherited development overrides', async () => {
  vi.stubEnv('ORCA_PLUGIN_AUTO_UPDATE', '1')
  expect(() => assertAieNativeLaunch()).toThrow(/unavailable/)
  expect(getLoadedUpdateStatus()).toMatchObject({ state: 'error', retryable: false })
  await expect(loadUpdaterService()).rejects.toThrow(/unavailable/)
  await expect(getRemoteServerUpdaterSnapshot('host')).resolves.toMatchObject({
    support: { automatic: false, reason: 'updater-unavailable' }
  })
  await expect(checkRemoteServerUpdater('host')).rejects.toThrow('remote_update_manual_required')
  expect(resolveBunAotTarget('darwin', 'arm64')).toBeNull()
})

it('ignores upstream share links and inherited cloud clients in packaged and dev builds', () => {
  expect(skillShareIdFromArguments(['orca://skills/share/abc'])).toBeNull()
  expect(skillShareIdFromArguments(['loupist-aie://skills/share/abc'])).toBe('abc')
  const env = {
    ORCA_CLOUD_DEV_AUTH: '1',
    ORCA_CLOUD_API_URL: 'https://example.invalid',
    ORCA_CLOUD_CLIENT_ID: 'test'
  }
  expect(isOrcaCloudDevAuthEnabled(env, false)).toBe(false)
  expect(getOrcaCloudAuthConfig(env, false, false).configured).toBe(false)
  expect(getOrcaCloudAuthConfig(env, true, true).configured).toBe(false)
})

it('rejects a credential directory redirected to a prior installation', async () => {
  const desktop = getDefaultUserDataPath()
  mkdirSync(desktop)
  const old = join(home, '.orca')
  mkdirSync(old)
  const store = createEncryptedApiKeyFileStore({
    fileName: 'fixture.enc',
    envelopePrefix: 'fixture:',
    providerLabel: 'fixture',
    logScope: 'fixture'
  })
  expect(await store.has()).toBe(false)
  symlinkSync(old, join(desktop, 'credentials'), 'junction')
  await expect(store.has()).rejects.toThrow(/linked/)
  await expect(store.clear()).rejects.toThrow(/linked/)
  await expect(getWorkspaceTokenDir()).rejects.toThrow(/linked/)
  expect(readdirSync(old)).toEqual([])
})
