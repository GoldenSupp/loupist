import { vi } from 'vitest'
import { loupistCliProfileCandidate } from '../../../../../../shared/app-lifecycle/identity/loupist-profile'

export function stubPairedServerCliProfile(home: string): string {
  for (const name of [
    'AGENT_SESSION_ID',
    'TERMINAL_HANDLE',
    'PANE_KEY',
    'PAIRING_CODE',
    'REMOTE_PAIRING',
    'ENVIRONMENT',
    'AGENT_LAUNCH_TOKEN'
  ]) {
    vi.stubEnv(`ORCA_${name}`, '')
  }
  for (const name of ['ID', 'INCARNATION', 'PROFILE_PATH']) {
    vi.stubEnv(`ORCA_RUNTIME_SOURCE_${name}`, '')
  }
  for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME']) {
    vi.stubEnv(key, home)
  }
  for (const key of ['LOUPIST_USER_DATA_PATH', 'LOUPIST_SERVER_DATA_PATH', 'ORCA_USER_DATA_PATH']) {
    vi.stubEnv(key, undefined)
  }
  const userDataPath = loupistCliProfileCandidate(process.env)
  vi.stubEnv('LOUPIST_USER_DATA_PATH', userDataPath)
  vi.stubEnv('ORCA_USER_DATA_PATH', userDataPath)
  return userDataPath
}
