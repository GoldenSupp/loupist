import { accessSync, constants, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import product from '../../../../src/shared/app-lifecycle/identity/aie-product.json'
import { aieAppData } from '../../../../src/shared/app-lifecycle/identity/aie-profile'

export const stage = '/opt/loupist-aie-smoke'
export const home = '/private/tmp/loupist-aie-smoke'
export const appData = aieAppData('darwin', home)
export const profile = join(appData, `${product.slug}-dev`)
export const bin = join(profile, 'cli', 'bin')
export const shim = join(bin, `${product.slug}-dev`)
export const node = join(stage, 'node')
export const electron = join(stage, 'Electron.app/Contents/MacOS/Electron')
export const cli = join(stage, 'cli.cjs')
export const launcher = `#!${node}\nrequire('${cli}')\n`
export const desktop = join(stage, 'desktop.cjs')
export const logs = join(home, 'Library', 'Logs')
export const temp = join(home, 'tmp')
export const cache = join(home, 'Library', 'Caches')
export const switches = [
  '--use-mock-keychain',
  '--password-store=basic',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--no-first-run',
  `--user-data-dir=${profile}`,
  `--disk-cache-dir=${cache}`
]

export const parentEnv = {
  ORCA_BACKGROUND_LAUNCH: '1',
  NODE_DISABLE_COMPILE_CACHE: '1',
  HOME: home
}
export const desktopEnv = {
  ...parentEnv,
  USERPROFILE: home,
  APPDATA: appData,
  XDG_CONFIG_HOME: appData,
  XDG_CACHE_HOME: cache,
  XDG_DATA_HOME: join(home, 'data'),
  XDG_STATE_HOME: join(home, 'state'),
  XDG_RUNTIME_DIR: join(home, 'run'),
  TMPDIR: temp,
  TMP: temp,
  TEMP: temp,
  LOUPIST_AIE_USER_DATA_PATH: profile,
  ORCA_USER_DATA_PATH: profile
}

export function requireSmoke(condition: unknown): asserts condition {
  if (!condition) {
    throw new Error(`Refusing an unverified ${product.name} smoke launch`)
  }
}

export function checkStagedFile(file: string, executable = false): void {
  requireSmoke(realpathSync.native(file) === file)
  for (let path = file; path !== '/'; path = dirname(path)) {
    const stat = lstatSync(path)
    requireSmoke(
      stat.uid === 0 && !(stat.mode & 0o022) && (path === file ? stat.isFile() : stat.isDirectory())
    )
  }
  accessSync(file, executable ? constants.X_OK : constants.R_OK)
}

export function checkPrivateDirectory(path: string): void {
  const stat = lstatSync(path)
  requireSmoke(
    stat.isDirectory() &&
      stat.uid === process.getuid?.() &&
      !(stat.mode & 0o077) &&
      realpathSync.native(path) === path
  )
}

export function checkCli(): void {
  checkStagedFile(cli)
  checkPrivateDirectory(bin)
  const stat = lstatSync(shim)
  requireSmoke(
    stat.isFile() &&
      stat.nlink === 1 &&
      stat.uid === process.getuid?.() &&
      (stat.mode & 0o777) === 0o700 &&
      readFileSync(shim, 'utf8') === launcher
  )
}

export function verifySmokeProcess(role: 'parent' | 'desktop' | 'cli', entry: string): void {
  const main = role === 'desktop'
  const file = main ? desktop : role === 'cli' ? cli : join(stage, 'parent.cjs')
  const executable = main ? electron : node
  const args = main ? [file, ...switches] : [role === 'cli' ? shim : file]
  const env: NodeJS.ProcessEnv =
    role === 'parent'
      ? parentEnv
      : role === 'cli'
        ? { ...desktopEnv, ORCA_DEV_CLI_INVOCATION: '1', ORCA_CLI_COMMAND: shim }
        : desktopEnv
  requireSmoke(
    process.platform === 'darwin' &&
      !product.nativeLaunchEnabled &&
      !product.globalCliEnabled &&
      !product.mobileCompanionEnabled &&
      !product.hostedServicesEnabled &&
      !product.updatesEnabled &&
      process.execPath === executable &&
      entry === file &&
      process.execArgv.length === 0 &&
      process.argv.length === args.length + 1 &&
      args.every((arg, i) => process.argv[i + 1] === arg) &&
      process.cwd() === (role === 'parent' ? stage : home) &&
      Object.keys(process.env).length === Object.keys(env).length &&
      Object.entries(env).every(([key, value]) => process.env[key] === value)
  )
  // The guest sandbox denies reading its own root-owned profile after it was installed.
  let denied = false
  try {
    accessSync(join(stage, 'guest.sb'), constants.R_OK)
  } catch (error) {
    denied = (error as NodeJS.ErrnoException).code === 'EPERM'
  }
  requireSmoke(denied && process.getuid?.() && userInfo().homedir === home && homedir() === home)
  checkStagedFile(executable, true)
  checkStagedFile(file)
  if (role !== 'parent') {
    for (const path of [home, appData, profile, bin, temp, cache, logs]) {
      checkPrivateDirectory(path)
    }
  }
}
