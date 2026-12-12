import { lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import product from './aie-product.json'

export function aieAppData(
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
  env: NodeJS.ProcessEnv = process.env
): string {
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support')
  }
  if (platform === 'win32') {
    return env.APPDATA || join(home, 'AppData', 'Roaming')
  }
  return env.XDG_CONFIG_HOME || join(home, '.config')
}

type ProfileKind = 'desktop' | 'dev' | 'server'

/** Launch inputs may select an AIE profile, never an arbitrary directory or a linked profile. */
export function aieProfilePath(appData: string, kind: ProfileKind, requested?: string): string {
  const name = kind === 'desktop' ? product.slug : `${product.slug}-${kind}`
  const root = requested || join(appData, name)
  const parts = relative(appData, root).split(sep)
  const worktree =
    kind === 'dev' &&
    parts.length === 2 &&
    parts[0] === `${name}-wt` &&
    /^[a-f0-9]{10}$/.test(parts[1])
  if (
    !isAbsolute(appData) ||
    !isAbsolute(root) ||
    (!worktree && (parts.length !== 1 || parts[0] !== name))
  ) {
    throw new Error(`Refusing a profile outside the ${product.name} namespace`)
  }
  let entry = appData
  for (const part of parts) {
    entry = join(entry, part)
    const stat = lstatSync(entry, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) {
      throw new Error(`Refusing a linked or invalid ${product.name} profile`)
    }
  }
  return resolve(root)
}

export function aieCliProfile(
  env: NodeJS.ProcessEnv,
  appData = aieAppData(process.platform, homedir(), env)
): string {
  const dev = env.ORCA_DEV_CLI_INVOCATION === '1' || env.ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT === '1'
  if (
    env.LOUPIST_AIE_SERVER_DATA_PATH ||
    env.ORCA_USER_DATA_PATH === join(appData, `${product.slug}-server`) ||
    (env.LOUPIST_AIE_USER_DATA_PATH &&
      env.ORCA_USER_DATA_PATH &&
      env.LOUPIST_AIE_USER_DATA_PATH !== env.ORCA_USER_DATA_PATH)
  ) {
    throw new Error('Refusing inconsistent or server-only AIE CLI identity')
  }
  return aieProfilePath(appData, dev ? 'dev' : 'desktop', env.LOUPIST_AIE_USER_DATA_PATH)
}
