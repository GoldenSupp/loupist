import { stageDesktopLaunch } from './desktop-launch'
import { sessionMcpLaunchGuard } from '../../mcp-servers/session-mcp-launch-guard'
import { sessionMcpLaunchRead } from '../../mcp-servers/session-mcp-launch-read'
import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import type { ObsidianSessionContext, ResolveSessionObsidian } from './session'
import type { ObsidianLaunchAuthority } from './session-owner'
import type { StructuredAgentLaunchSources } from '../../runtime/agent-session/launch/structured-agent-launch-composition'

type Bind = (
  sessionId: string,
  names: ReadonlySet<string>,
  current: () => boolean,
  replaced: AbortSignal
) => Promise<'registered' | 'unavailable'>
const owners = new WeakMap<SessionMcpTools, ObsidianLaunchAuthority>()
const issued = new WeakSet<SessionMcpTools>()
const pending = new WeakMap<SessionMcpTools, Bind>()

// Call at authenticated offer creation, before returning the exact tools to launch composition.
export function registerObsidianLaunch(owner: ObsidianLaunchAuthority) {
  const { offer } = owner
  if (issued.has(offer) || pending.has(offer) || !offer.hostNames.size || offer.botId !== null) {
    throw new Error('Invalid Obsidian launch')
  }
  issued.add(offer)
  owners.set(offer, owner)
}

function takeOwner(offer: SessionMcpTools): ResolveSessionObsidian | undefined {
  const owner = owners.get(offer)
  owners.delete(offer)
  if (!owner) {
    return undefined
  }
  return async function resolveSessionObsidian(scope, delivered, launch) {
    return launch.offer === offer &&
      !launch.ended.aborted &&
      owner.scope.sessionId === scope.sessionId &&
      owner.spawnToken === launch.spawnToken &&
      delivered.includes(owner.name)
      ? owner
      : null
  }
}

// Bind only after this exact offer survives the agent's own config and managed policy.
export function takeObsidianBinding(offer: SessionMcpTools) {
  const bind = pending.get(offer)
  pending.delete(offer)
  return bind
}

export function sessionToolSources(
  context: ObsidianSessionContext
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
      const tools = offer.forLaunch(sessionId, isCurrent)
      if (!isCurrent()) {
        return tools
      }
      const registered = takeOwner(tools)
      const resolver = context.deps.resolveSessionObsidian ?? registered
      if (!resolver && !tools.hostNames.size) {
        stageDesktopLaunch(context, record, cwd, spawnToken, tools, isCurrent)
      }
      if (!tools.botId && tools.hostNames.size && resolver) {
        pending.set(tools, async (sessionId, names, current, replaced) => {
          if (sessionId !== record.sessionId || !names.size || !current()) {
            return 'unavailable'
          }
          try {
            const { bindObsidianSession } = await import('./session')
            return await bindObsidianSession(context, record, {
              spawnToken,
              names,
              stillDelivered: current,
              replaced,
              offer: tools,
              resolveSessionObsidian: resolver
            })
          } catch {
            return 'unavailable'
          }
        })
      }
      return tools
    }
  }
}
