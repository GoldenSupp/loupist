import type { StructuredAgentAdapterContext } from '../runtime/agent-session/installation/structured-agent-runtime-registration-types'
import type { StructuredAgentLaunchSources } from '../runtime/agent-session/launch/structured-agent-launch-composition'
import { sessionMcpLaunchGuard } from './session-mcp-launch-guard'
import { sessionMcpLaunchRead } from './session-mcp-launch-read'
export function sessionToolSources(
  context: Pick<StructuredAgentAdapterContext, 'store' | 'deps'>
): Pick<StructuredAgentLaunchSources, 'resolveToolServers'> {
  const resolve = context.deps.resolveSessionToolServers
  if (!resolve) {
    return {}
  }
  return {
    async resolveToolServers(record, cwd, relays, spawnToken, current) {
      if (!spawnToken || sessionMcpLaunchRead.getStore() === record.sessionId) {
        const preview = await resolve(record, cwd, relays, spawnToken, () => false)
        return preview.forLaunchRead(record.sessionId)
      }
      const { sessionId } = record
      const isCurrent =
        current ?? sessionMcpLaunchGuard(context.store, record, spawnToken, context.deps)
      const offer = await resolve(record, cwd, relays, spawnToken, isCurrent)
      return offer.forLaunch(sessionId, isCurrent)
    }
  }
}
