import { lstatSync } from 'node:fs'
import { loupistCliProfile } from '../../../shared/app-lifecycle/identity/loupist-profile'
import { SERVE_USER_DATA_PATH_ENV } from '../../../shared/remote-runtime/serve-supervisor/serve-user-data-path'

/** Keep the dev runner's internal path hint aligned with the validated Loupist profile. */
function launchesDevApp(env: NodeJS.ProcessEnv): boolean {
  return env.ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT === '1'
}

/** Resolve absolutely: the launched child runs from the app root, not the caller’s cwd. */
export function resolveLaunchUserDataPath(env: NodeJS.ProcessEnv = process.env): string {
  return loupistCliProfile(lstatSync, env)
}

/** Pin the profile through both packaged and dev entry points. */
export function pinLaunchUserDataPath(
  args: string[],
  env: NodeJS.ProcessEnv,
  userDataPath: string
): { args: string[]; env: NodeJS.ProcessEnv } {
  const pinnedEnv: NodeJS.ProcessEnv = {
    ...env,
    LOUPIST_USER_DATA_PATH: userDataPath,
    ORCA_USER_DATA_PATH: userDataPath
  }
  if (launchesDevApp(env)) {
    pinnedEnv.ORCA_DEV_USER_DATA_PATH = userDataPath
  }
  return { args: [...args, `--user-data-dir=${userDataPath}`], env: pinnedEnv }
}

/** Serve checks this profile before acquiring its instance lock. */
export function pinServeUserDataPath(
  args: string[],
  env: NodeJS.ProcessEnv,
  userDataPath: string
): { args: string[]; env: NodeJS.ProcessEnv } {
  const pinned = pinLaunchUserDataPath(args, env, userDataPath)
  return { args: pinned.args, env: { ...pinned.env, [SERVE_USER_DATA_PATH_ENV]: userDataPath } }
}
