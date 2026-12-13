import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  isRuntimeStartingDevCliCommand,
  prepareDevCliTerminalWrappers
} from './dev-cli-terminal-wrapper.mjs'

const projectDir = path.resolve(import.meta.dirname, '../../../..')
const nodeExecutable = process.env.ORCA_TEST_NODE_EXECUTABLE ?? process.execPath
const launcherFiles = [
  'src/shared/app-lifecycle/identity/aie-product.json',
  'config/scripts/development/launch/orca-dev.mjs',
  'config/scripts/development/launch/dev-cli-terminal-wrapper.mjs',
  'config/scripts/development/instance-isolation/dev-instance-isolation.mjs'
]

const fixtureCli = `
  const env = process.env
  process.stdout.write(JSON.stringify({
    argv: process.argv.slice(2),
    userData: env.ORCA_USER_DATA_PATH,
    appExecutable: env.ORCA_APP_EXECUTABLE,
    pin: env.LOUPIST_AIE_USER_DATA_PATH,
    command: env.ORCA_CLI_COMMAND,
    remote: env.ORCA_ENVIRONMENT,
    runtimeSocket: env.ORCA_RUNTIME_SOCKET,
    pairing: env.ORCA_PAIRING_CODE,
    open: env.LOUPIST_AIE_OPEN_COMMAND
  }))
`

function createFakeCheckout(root, name) {
  const dir = path.join(root, name)
  for (const file of launcherFiles) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    copyFileSync(path.join(projectDir, file), path.join(dir, file))
  }
  mkdirSync(path.join(dir, 'out', 'cli'), { recursive: true })
  writeFileSync(path.join(dir, 'out', 'cli', 'index.js'), fixtureCli)
  return {
    dir,
    launcher: path.join(dir, 'config/scripts/development/launch/orca-dev.mjs')
  }
}

function baseProcessEnv(homeRoot) {
  return {
    ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    ...(process.env.COMSPEC ? { COMSPEC: process.env.COMSPEC } : {}),
    ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
    ...(process.env.TMP ? { TMP: process.env.TMP } : {}),
    ORCA_BACKGROUND_LAUNCH: '1',
    HOME: homeRoot,
    USERPROFILE: homeRoot,
    APPDATA: path.join(homeRoot, 'AppData', 'Roaming'),
    XDG_CONFIG_HOME: path.join(homeRoot, '.config')
  }
}

describe('dev-cli-terminal-wrapper quoting and shim ownership', { timeout: 60_000 }, () => {
  let root
  let homeEnv
  let checkoutA
  let checkoutB

  beforeAll(() => {
    root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'orca-dev-shim-guard-')))
    const homeRoot = path.join(root, 'home')
    mkdirSync(homeRoot, { recursive: true })
    homeEnv = baseProcessEnv(homeRoot)
    checkoutA = createFakeCheckout(root, 'checkout-a')
    checkoutB = createFakeCheckout(root, 'checkout-b')
  })

  afterAll(() => {
    if (root) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('detects runtime-starting commands while skipping global value flags, --help, --reclaim-stale-lock, and serve subcommands', () => {
    expect(isRuntimeStartingDevCliCommand(['serve'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['serve', '--json'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['open'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['--json', 'open'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['--environment', 'local', 'serve'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['--pairing-code', 'abc123', 'open'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['--port', '6768', 'serve'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['serve', '--port', '6768'])).toBe(true)
    expect(isRuntimeStartingDevCliCommand(['serve', '--help', '--help=false'])).toBe(true)

    expect(isRuntimeStartingDevCliCommand([])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['status'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['--environment', 'serve', 'status'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['--pairing-code', 'open', 'status'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['--pairing-code=open', 'status'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', '--help'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', '-h', '--help=false'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['--help', 'serve'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['open', '--help'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', '--reclaim-stale-lock'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', '--reclaim-stale-lock=true'])).toBe(false)
    expect(
      isRuntimeStartingDevCliCommand([
        'serve',
        '--reclaim-stale-lock',
        '--reclaim-stale-lock=false'
      ])
    ).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', 'service', 'status'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', '--json', 'service', 'status'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', 'reset-identity'])).toBe(false)
    expect(isRuntimeStartingDevCliCommand(['serve', 'restore', 'resume'])).toBe(false)
  })

  it("keeps another checkout's profile shim bytes untouched on non-runtime commands and updates them only for runtime-starting commands", () => {
    const profileP = path.join(root, 'profile-p')
    const prepare = (checkout, args) =>
      prepareDevCliTerminalWrappers({
        repoRoot: checkout.dir,
        userDataPath: profileP,
        electronExecutable: path.join(checkout.dir, 'Electron'),
        writeUserDataBin: isRuntimeStartingDevCliCommand(args)
      })
    expect(() => prepare(checkoutA, ['status'])).toThrow('No matching profile-local')
    const { binDir, launcherPath } = prepare(checkoutA, ['open'])
    const suffix = process.platform === 'win32' ? '.cmd' : ''
    expect(launcherPath).toBe(path.join(profileP, 'cli', 'bin', `loupist-dev${suffix}`))
    const shims = [launcherPath, path.join(binDir, `loupist${suffix}`)]
    const original = readFileSync(launcherPath, 'utf8')
    expect(original).toContain(path.join(checkoutA.dir, 'out', 'cli', 'index.js'))

    const nonRuntimeInvocations = [
      ['status'],
      ['--environment', 'serve', 'status'],
      ['--pairing-code', 'open', 'status'],
      ['serve', '--help'],
      ['serve', '--reclaim-stale-lock']
    ]

    for (const args of nonRuntimeInvocations) {
      expect(prepare(checkoutA, args).launcherPath).toBe(launcherPath)
      expect(() => prepare(checkoutB, args)).toThrow('No matching profile-local')
      for (const shim of shims) {
        expect(readFileSync(shim, 'utf8')).toBe(original)
      }
    }

    prepare(checkoutB, ['--environment', 'local', 'serve'])
    for (const shim of shims) {
      expect(readFileSync(shim, 'utf8')).toContain(
        path.join(checkoutB.dir, 'out', 'cli', 'index.js')
      )
    }
    expect(() => prepare(checkoutA, ['status'])).toThrow('No matching profile-local')
  })

  it.skipIf(process.platform === 'win32')(
    'single-quotes POSIX wrapper paths so $(), backticks, $VAR, and apostrophes stay literal',
    () => {
      const subshellMarker = path.join(root, 'subshell-ran')
      const backtickMarker = path.join(root, 'backtick-ran')
      const { dir: trickyCheckout } = createFakeCheckout(
        root,
        `repo $(touch ${subshellMarker}) \`touch ${backtickMarker}\` $EXPANDED it's`
      )
      const trickyProfile = path.join(root, `profile $(touch ${subshellMarker}) $EXPANDED it's`)
      const trickyElectron = path.join(root, `electron $EXPANDED it's`)

      const { launcherPath } = prepareDevCliTerminalWrappers({
        repoRoot: trickyCheckout,
        userDataPath: trickyProfile,
        electronExecutable: trickyElectron
      })

      const result = spawnSync('bash', [launcherPath, 'status', '--json'], {
        env: {
          ...homeEnv,
          PATH: `${path.dirname(nodeExecutable)}${path.delimiter}${process.env.PATH ?? '/usr/bin:/bin'}`,
          ORCA_ENVIRONMENT: 'remote',
          ORCA_RUNTIME_SOCKET: '/tmp/stale-orca.sock',
          ORCA_PAIRING_CODE: 'stale',
          LOUPIST_AIE_OPEN_COMMAND: 'stale',
          EXPANDED: 'SHOULD_NOT_EXPAND'
        },
        encoding: 'utf8'
      })
      expect(result.status).toBe(0)
      expect(existsSync(subshellMarker)).toBe(false)
      expect(existsSync(backtickMarker)).toBe(false)
      expect(JSON.parse(result.stdout)).toEqual({
        argv: ['status', '--json'],
        userData: trickyProfile,
        pin: trickyProfile,
        command: launcherPath,
        appExecutable: trickyElectron
      })
    }
  )

  it('refuses before launching or echoing an inherited command with control characters', () => {
    const profileP = path.join(root, 'notice-profile')
    const rawCliCommand = `/tmp/fake\x1b[31m\n\r\x9b2J/orca`
    const run = spawnSync(nodeExecutable, [checkoutA.launcher, 'status'], {
      env: {
        ...homeEnv,
        ORCA_CLI_COMMAND: rawCliCommand,
        ORCA_USER_DATA_PATH: path.join(root, 'real-profile'),
        ORCA_DEV_USER_DATA_PATH: profileP,
        ORCA_APP_EXECUTABLE: path.join(checkoutA.dir, 'Electron')
      },
      encoding: 'utf8'
    })
    expect(run.status).toBe(1)
    expect(run.stdout).toBe('')
    expect(run.stderr).toContain('No matching profile-local')
    expect(existsSync(profileP)).toBe(false)
    expect(run.stderr).not.toContain('\x1b')
    expect(run.stderr).not.toContain('\x9b')
    expect(run.stderr).not.toContain('\r')
    expect(run.stderr).not.toContain('/tmp/fake')
  })
})
