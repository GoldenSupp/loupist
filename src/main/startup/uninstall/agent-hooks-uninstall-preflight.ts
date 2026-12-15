import { app } from 'electron'
import type { AgentHookInstallStatus } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { ElectronAppEnvironment } from '../../host/electron-app-environment'
import { ensureWindowsAppDataPath } from '../windows-startup/windows-app-data-path'

/** The NSIS uninstaller's flag (config/nsis/orca-installer-hooks.nsh); keep the two in sync. */
export const AGENT_HOOKS_UNINSTALL_FLAG = '--orca-uninstall-remove-agent-hooks'

// Uninstall must finish even if an agent's config never answers.
const UNINSTALL_HOOK_REMOVAL_TIMEOUT_MS = 30_000

type UninstallRemovalStatus = Pick<AgentHookInstallStatus, 'state' | 'detail'> & { agent: string }

/** Exit code 0 only when every agent's managed hooks were removed or never there. */
export async function removeAgentHooksForUninstall(
  removeHooks: () => Promise<readonly UninstallRemovalStatus[]>
): Promise<number> {
  try {
    const statuses = await removeHooks()
    const failed = statuses.filter((status) => status.state === 'error')
    for (const status of failed) {
      console.warn(
        `[agent-hooks] uninstall left ${status.agent} hooks: ${status.detail ?? 'error'}`
      )
    }
    return failed.length === 0 ? 0 : 1
  } catch (error) {
    console.warn('[agent-hooks] uninstall could not remove managed agent hooks:', error)
    return 1
  }
}

// Shared plugin files have no Loupist placement receipts. Only remove namespaced hooks.
export function runAgentHooksUninstallPreflight(argv: readonly string[] = process.argv): boolean {
  if (!argv.includes(AGENT_HOOKS_UNINSTALL_FLAG)) {
    return false
  }
  // Armed first: nothing below may leave the uninstaller waiting on an error box.
  const timeout = setTimeout(() => app.exit(1), UNINSTALL_HOOK_REMOVAL_TIMEOUT_MS)
  try {
    process.env.ORCA_BACKGROUND_LAUNCH = '1'
    // The same userData the app's managed runtime homes live under.
    ensureWindowsAppDataPath(app)
    // Removers read userData through this port (Claude's profile homes); the app's own preflight is skipped.
    setAppEnvironment(new ElectronAppEnvironment())
  } catch (error) {
    console.warn('[agent-hooks] uninstall could not start removing managed agent hooks:', error)
    clearTimeout(timeout)
    app.exit(1)
    return true
  }
  // Loaded only here, so ordinary startup never pays for every agent's hook module.
  void removeAgentHooksForUninstall(async () => {
    const { removeManagedAgentHooks } =
      await import('../../agent-hooks/installation/managed-agent-hook-controls')
    return removeManagedAgentHooks()
  }).then((code) => {
    clearTimeout(timeout)
    app.exit(code)
  })
  return true
}
