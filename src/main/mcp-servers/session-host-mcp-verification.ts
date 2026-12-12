import { botToolsEpoch } from '../bots/bot-tools-revision'
import { mcpServersWithDigestsForLaunch } from './mcp-host-list-launch'
import { sessionHostMcpDelivered } from './session-host-mcp-delivery'
import type { SessionLaunchedTools } from './session-mcp-launch'

// Tray comparisons tolerate missing state and failed reads. Authorization cannot.
export function createSessionHostVerification(
  lookup: (id: string) => SessionLaunchedTools | undefined
) {
  const tokens = new WeakMap<SessionLaunchedTools, string>()
  return {
    remember(launch: SessionLaunchedTools | null, token?: string) {
      if (launch?.host && !launch.bot && token) {
        tokens.set(launch, token)
      }
    },
    async verify(id: string, token: string, names: readonly string[]) {
      const launch = lookup(id)
      const host = launch?.host
      const delivered = sessionHostMcpDelivered(id)
      if (
        !host ||
        tokens.get(launch) !== token ||
        !delivered ||
        delivered === 'ignored' ||
        !names.length ||
        !names.every((name) => delivered.has(name) && Object.hasOwn(host.digests, name))
      ) {
        return false
      }
      const epoch = botToolsEpoch(host.folder)
      const current = await mcpServersWithDigestsForLaunch(host.agent, host.workspace, host.folder)
      return (
        lookup(id) === launch &&
        sessionHostMcpDelivered(id) === delivered &&
        botToolsEpoch(host.folder) === epoch &&
        names.every(
          (name) =>
            Object.hasOwn(current.digests, name) && current.digests[name] === host.digests[name]
        )
      )
    }
  }
}
