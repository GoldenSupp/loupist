import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import type { StructuredAgentAdapterContext } from '../../runtime/agent-session/installation/structured-agent-runtime-registration-types'
import type { StructuredAgentLaunchSources } from '../../runtime/agent-session/launch/structured-agent-launch-composition'

type Bind = (
  sessionId: string,
  names: ReadonlySet<string>,
  current: () => boolean
) => Promise<'registered' | 'unavailable'>
const pending = new WeakMap<SessionMcpTools, Bind>()

// Bind only after this exact offer survives the agent's own config and managed policy.
export function takeObsidianBinding(offer: SessionMcpTools) {
  const bind = pending.get(offer)
  pending.delete(offer)
  return bind
}

export function sessionToolSources(
  context: Pick<StructuredAgentAdapterContext, 'deps' | 'store'>
): Pick<StructuredAgentLaunchSources, 'resolveToolServers'> {
  const resolve = context.deps.resolveSessionToolServers
  if (!resolve) {
    return {}
  }
  if (!context.deps.resolveSessionObsidian) {
    return { resolveToolServers: resolve }
  }
  return {
    async resolveToolServers(record, cwd, relays, spawnToken) {
      const tools = await resolve(record, cwd, relays, spawnToken)
      if (spawnToken && !tools.botId && tools.hostNames.size) {
        pending.set(tools, async (sessionId, names, current) => {
          if (sessionId !== record.sessionId || !names.size || !current()) {
            return 'unavailable'
          }
          const obsidian = await import('./session').catch(() => null)
          return obsidian
            ? obsidian.bindObsidianSession(context, record, spawnToken, names, current)
            : 'unavailable'
        })
      }
      return tools
    }
  }
}
