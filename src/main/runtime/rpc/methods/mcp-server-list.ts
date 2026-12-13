import { isolatedDesktop } from '../../../startup/mac-local-build'
import { withMcpAgentProblems } from '../../../mcp-servers/mcp-agent-problems'
import { macLocalToolRefusal } from '../../../mcp-servers/mac-local-tools'
import { botToolDetail } from '../../../../shared/bot-tools'
import { mcpAgentFilesFrom, type McpServer } from '../../../../shared/mcp-servers/mcp-servers'
import { readHostEntries, readMcpHostList } from '../../../mcp-servers/mcp-host-list'
import { mcpServerSettingsOf } from '../../../mcp-servers/mcp-host-list-launch'
import { mcpHostListFolder } from '../../../mcp-servers/mcp-host-list-folder'

export async function sessionMcpServerList() {
  if (!isolatedDesktop) {
    return withMcpAgentProblems(await readMcpHostList())
  }
  const { entries } = await readHostEntries(mcpHostListFolder())
  const servers: McpServer[] = []
  const unavailable: { name: string; reason: string }[] = []
  for (const entry of entries) {
    const reason = await macLocalToolRefusal(entry)
    const { server, id, extras } = entry
    if (reason) {
      unavailable.push({ name: server.name, reason })
      continue
    }
    servers.push({
      ...mcpServerSettingsOf(extras),
      id,
      name: server.name,
      detail: botToolDetail(server),
      transport: 'command',
      remote: false
    })
  }
  return {
    servers,
    agentFiles: mcpAgentFilesFrom(() => false),
    unavailable,
    relay: false,
    cloudEvents: false,
    botTools: false
  }
}
