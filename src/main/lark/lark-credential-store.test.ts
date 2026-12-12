import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { setSecretStore } from '../../shared/secure-storage/secret-store'
import { CredentialDecryptionError } from '../credentials/integration-credential-file'
import { initDataPath } from '../persistence/loading-store/user-data-path'
import { defaultLarkCredentialStorePath, LarkCredentialStore } from './lark-credential-store'
import { LarkHostService } from './lark-host-service'
import { LarkStateStore } from './lark-state-store'

const home = vi.hoisted(() => ({ dir: '' }))
vi.mock('node:os', async (actual) => ({
  ...(await actual<object>()),
  homedir: () => home.dir
}))

const SECRET_STORE_SLOT = Symbol.for('orca.host.secretStore')

function xorBuffer(data: Buffer): Buffer {
  const out = Buffer.alloc(data.length)
  for (let i = 0; i < data.length; i += 1) {
    out[i] = data[i]! ^ 0x5a
  }
  return out
}

describe('LarkCredentialStore', () => {
  const dirs: string[] = []
  let previousSecretStore: PropertyDescriptor | undefined

  beforeEach(() => {
    previousSecretStore = Object.getOwnPropertyDescriptor(globalThis, SECRET_STORE_SLOT)
    home.dir = mkdtempSync(join(tmpdir(), 'lark-home-'))
    dirs.push(home.dir)
    setSecretStore({
      isEncryptionAvailable: () => true,
      describeProtectionGap: () => null,
      encryptString: (plaintext) =>
        Buffer.concat([Buffer.from('ENC:'), xorBuffer(Buffer.from(plaintext, 'utf-8'))]),
      decryptString: (ciphertext) => {
        if (!ciphertext.subarray(0, 4).equals(Buffer.from('ENC:'))) {
          throw new Error('bad ciphertext')
        }
        return xorBuffer(ciphertext.subarray(4)).toString('utf-8')
      }
    })
  })

  afterEach(() => {
    Object.defineProperty(
      globalThis,
      SECRET_STORE_SLOT,
      previousSecretStore ?? { value: undefined, writable: true, configurable: true }
    )
    installFakeAppEnvironment()
    initDataPath()
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function makeStore(): { store: LarkCredentialStore; filePath: string } {
    const dir = mkdtempSync(join(tmpdir(), 'lark-cred-store-'))
    dirs.push(dir)
    const filePath = join(dir, 'lark', 'apps.enc')
    return { store: new LarkCredentialStore(filePath), filePath }
  }

  it('encrypts credentials on disk and round-trips per-app reads and updates', async () => {
    const { store, filePath } = makeStore()

    await store.saveApp({
      appId: 'cli_testapp00000001',
      appSecret: 'sec_top_secret_value_1',
      region: 'feishu',
      botId: 'bot-scout',
      ownerOpenId: 'ou_testowner000001',
      ownerName: 'Ada',
      tenantName: 'Acme CN',
      botOpenId: 'ou_testbot00000001',
      botName: 'Scout',
      groupMsgStatus: 'active'
    })

    const rawOnDisk = readFileSync(filePath)
    expect(rawOnDisk.toString('utf-8')).not.toContain('sec_top_secret_value_1')
    expect(rawOnDisk.subarray(0, 4).toString('utf-8')).toBe('ENC:')

    const loaded = await store.getApp('cli_testapp00000001')
    expect(loaded).toMatchObject({
      appId: 'cli_testapp00000001',
      appSecret: 'sec_top_secret_value_1',
      region: 'feishu',
      botId: 'bot-scout',
      ownerOpenId: 'ou_testowner000001',
      botOpenId: 'ou_testbot00000001',
      groupMsgStatus: 'active'
    })

    const updated = await store.updateApp('cli_testapp00000001', {
      groupMsgStatus: 'pending_admin',
      tenantName: 'Acme CN HQ'
    })
    expect(updated?.groupMsgStatus).toBe('pending_admin')
    expect(updated?.tenantName).toBe('Acme CN HQ')
    expect(updated?.appSecret).toBe('sec_top_secret_value_1')
  })

  it('deletes all apps for a removed bot while keeping other bots intact and unlinks when empty', async () => {
    const { store, filePath } = makeStore()

    await store.saveApp({
      appId: 'cli_testapp00000001',
      appSecret: 'sec_one',
      region: 'lark',
      botId: 'bot-scout'
    })
    await store.saveApp({
      appId: 'cli_testapp00000002',
      appSecret: 'sec_two',
      region: 'feishu',
      botId: 'bot-pip'
    })

    const removed = await store.deleteAppsForBot('bot-scout')
    expect(removed).toEqual(['cli_testapp00000001'])
    expect(await store.getApp('cli_testapp00000001')).toBeNull()
    expect((await store.getAppsForBot('bot-pip')).map((entry) => entry.appId)).toEqual([
      'cli_testapp00000002'
    ])

    expect(await store.deleteApp('cli_testapp00000002')).toBe(true)
    expect(await store.deleteApp('cli_testapp00000002')).toBe(false)
    expect(await store.listApps()).toEqual([])
    expect(() => statSync(filePath)).toThrow()
  })

  it('falls back to owner-only plaintext when OS keyring encryption is unavailable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setSecretStore({
      isEncryptionAvailable: () => false,
      describeProtectionGap: () => null,
      encryptString: () => {
        throw new Error('unavailable')
      },
      decryptString: () => {
        throw new Error('unavailable')
      }
    })
    try {
      const { store, filePath } = makeStore()
      await store.saveApp({
        appId: 'cli_testapp00000003',
        appSecret: 'sec_headless',
        region: 'lark',
        botId: 'bot-headless'
      })
      if (process.platform !== 'win32') {
        expect(statSync(filePath).mode & 0o777).toBe(0o600)
      }
      expect((await store.getApp('cli_testapp00000003'))?.appSecret).toBe('sec_headless')
    } finally {
      warn.mockRestore()
    }
  })

  it('throws CredentialDecryptionError on undecryptable ciphertext', async () => {
    const { store, filePath } = makeStore()
    await store.saveApp({
      appId: 'cli_testapp00000004',
      appSecret: 'sec_four',
      region: 'lark',
      botId: 'bot-four'
    })
    writeFileSync(filePath, Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe]))

    await expect(store.listApps()).rejects.toBeInstanceOf(CredentialDecryptionError)
  })

  it('keeps Lark credentials and state in the selected profile even when legacy data exists', async () => {
    const appData = join(home.dir, 'appData')
    const desktop = join(appData, 'loupist-aie')
    installFakeAppEnvironment({
      getPath: (name) => (name === 'appData' ? appData : name === 'home' ? home.dir : desktop)
    })
    initDataPath()

    const legacy = join(home.dir, '.orca')
    await new LarkCredentialStore(join(legacy, 'lark', 'apps.enc')).saveApp({
      appId: 'cli_testapp00000001',
      appSecret: 'sec_legacy',
      region: 'lark',
      botId: 'bot-legacy'
    })
    const legacyState = new LarkStateStore(join(legacy, 'lark-state.json'))
    await legacyState.load()
    legacyState.markMessageSeen('cli_testapp00000001', 'om_legacy', 1_000)
    await legacyState.flush()
    legacyState.close()

    expect(defaultLarkCredentialStorePath()).toBe(join(desktop, 'lark', 'apps.enc'))
    for (const userDataPath of [
      desktop,
      join(appData, 'loupist-aie-dev'),
      join(appData, 'loupist-aie-server'),
      join(appData, 'Orca'),
      join(appData, 'orca-dev'),
      legacy
    ]) {
      const credentials = join(userDataPath, 'lark', 'apps.enc')
      const state = join(userDataPath, 'lark-state.json')
      expect(defaultLarkCredentialStorePath(userDataPath)).toBe(credentials)
      const service = new LarkHostService({
        userDataPath,
        getBots: () => [],
        seam: () => null,
        host: () => ({}),
        isEnabled: () => false
      })
      try {
        expect(service.credentialStore.path).toBe(credentials)
        expect(service.stateStore.path).toBe(state)
        const apps = await service.credentialStore.listApps()
        expect(apps.map((app) => app.botId)).toEqual(userDataPath === legacy ? ['bot-legacy'] : [])
        await service.stateStore.load()
        expect(service.stateStore.getLastInboundMessageAt('cli_testapp00000001')).toBe(
          userDataPath === legacy ? 1_000 : undefined
        )
      } finally {
        service.stop()
      }
    }
  })

  it('isolates non-standard profile Lark credentials and state under <userData>', async () => {
    const isolatedDir = mkdtempSync(join(tmpdir(), 'lark-isolated-profile-'))
    dirs.push(isolatedDir)

    const service = new LarkHostService({
      userDataPath: isolatedDir,
      getBots: () => [],
      seam: () => null,
      host: () => ({}),
      isEnabled: () => false
    })
    try {
      expect(service.credentialStore.path).toBe(join(isolatedDir, 'lark', 'apps.enc'))
      expect(service.stateStore.path).toBe(join(isolatedDir, 'lark-state.json'))

      await service.credentialStore.saveApp({
        appId: 'cli_isolatedapp00001',
        appSecret: 'sec_isolated_value',
        region: 'lark',
        botId: 'bot-isolated'
      })
      await service.stateStore.load()
      service.stateStore.markMessageSeen('cli_isolatedapp00001', 'om_msg_1', 1_000)
      await service.stateStore.flush()

      expect(existsSync(join(isolatedDir, 'lark', 'apps.enc'))).toBe(true)
      expect(existsSync(join(isolatedDir, 'lark-state.json'))).toBe(true)
    } finally {
      service.stop()
    }
  })
})
