import type { Bot } from '../../shared/bot-types'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentSessionRuntimeDeps } from '../runtime/agent-session/installation/structured-agent-session-runtime-contract'
import { BoundedMap } from '../../shared/collections/bounded-map'
import {
  createSessionLaunchedToolsStore,
  sessionHostMcpChanges,
  sessionLaunchToolsChanged,
  sessionLaunchToolsOutdated,
  sessionMcpLaunchTools
} from '../mcp-servers/session-mcp-launch'
import { createSessionHostVerification } from '../mcp-servers/session-host-mcp-verification'
import { sessionMcpLaunchRead } from '../mcp-servers/session-mcp-launch-read'
import { sessionHostMcpDelivered } from '../mcp-servers/session-host-mcp-delivery'
import { getBotMcpWorkspaceKey } from './bot-project-session-context'
import type { BotProjectRuntimeEnvStore } from './bot-project-runtime-env'

export function createBotSessionToolWiring(
  botOfRecord: (record: AgentSessionRecord) => Bot | null,
  botById: (botId: string) => Bot | undefined,
  store: () => BotProjectRuntimeEnvStore
): Required<Pick<StructuredAgentSessionRuntimeDeps, 'resolveSessionToolServers' | 'launchTools'>> {
  /** The tools each chat's running agent launched with; a chat with none here never refreshes.
   *  Zero-server launches are tracked separately so they cannot evict warm chats with MCP tools. */
  const launchedTools = createSessionLaunchedToolsStore()
  const verification = createSessionHostVerification(launchedTools.getWithServers)
  const launchedBotIds = new BoundedMap<string, string>({ maxEntries: 2_000 })
  const botKey = (id: string): string | undefined => {
    const bot = botById(launchedBotIds.get(id) ?? '')
    return bot ? getBotMcpWorkspaceKey(bot, store()) : undefined
  }
  return {
    // Every session: a bot's own tools in its home, and the host's MCP servers where they're on.
    resolveSessionToolServers: async (record, launchDirectory, relays, spawnToken, current) => {
      const bot = botOfRecord(record)
      const { tools, launched } = await sessionMcpLaunchTools(bot, record, launchDirectory, {
        relays,
        ...(spawnToken ? { spawnToken } : {}),
        isHostMcpEnabled: () => botOfRecord(record)?.hostMcpServers === true,
        ...(bot ? { workspaceKey: getBotMcpWorkspaceKey(bot, store()) } : {})
      })
      if (sessionMcpLaunchRead.getStore() === record.sessionId || current?.() === false) {
        return tools
      }
      verification.remember(launched, spawnToken)
      launchedTools.set(record.sessionId, launched)
      if (launched && bot) {
        launchedBotIds.set(record.sessionId, bot.id)
      } else {
        launchedBotIds.delete(record.sessionId)
      }
      return tools
    },
    launchTools: {
      changed: async (id) => {
        const l = launchedTools.get(id)
        return l ? sessionLaunchToolsChanged(l, sessionHostMcpDelivered(id), botKey(id)) : false
      },
      outdated: (id) => {
        const l = launchedTools.get(id)
        return l !== undefined && sessionLaunchToolsOutdated(l)
      },
      verifyHostServers: verification.verify,
      hostChanges: async (id) => {
        const l = launchedTools.getWithServers(id)
        return l ? sessionHostMcpChanges(l, sessionHostMcpDelivered(id), botKey(id)) : new Map()
      }
    }
  }
}
