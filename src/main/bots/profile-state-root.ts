import { homedir } from 'node:os'
import { join } from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  loupistAppData,
  desktopProfileCandidate
} from '../../shared/app-lifecycle/identity/loupist-profile'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'

export type ProfileStatePaths = {
  userData: string
  appData: string
  home: string
  xdgDataHome?: string
}

function resolveProfileStatePaths(userDataPath?: string): ProfileStatePaths {
  const home = homedir()
  const hasEnv = hasAppEnvironment()
  const appData = hasEnv
    ? getAppEnvironment().getPath('appData')
    : loupistAppData(process.platform, home)
  const userData =
    userDataPath ?? (hasEnv ? getCanonicalUserDataPath() : desktopProfileCandidate(appData))
  return {
    userData,
    appData,
    home,
    xdgDataHome: process.env.XDG_DATA_HOME || undefined
  }
}

export function profileStateRoot(paths: ProfileStatePaths = resolveProfileStatePaths()): string {
  return paths.userData
}

export function connectorStateFolder(
  connector: string,
  userDataPath?: string,
  paths?: Omit<ProfileStatePaths, 'userData'>
): string {
  const resolved = paths
    ? { ...paths, userData: userDataPath ?? desktopProfileCandidate(paths.appData) }
    : resolveProfileStatePaths(userDataPath)
  return join(profileStateRoot(resolved), connector)
}
