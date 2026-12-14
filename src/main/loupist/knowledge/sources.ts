import {
  isMcpServerOnInWorkspace,
  mcpServerWorkspaceKeyOf,
  type McpServer
} from '../../../shared/mcp-servers/mcp-servers'
import type { Mount } from './markdown'
import { basename } from 'node:path'

export function sources(workspace: string, mounts: Mount[], servers: McpServer[]) {
  const key = mcpServerWorkspaceKeyOf(workspace)
  return [
    { id: 'builtin', kind: 'builtin', name: 'World · Lens', status: 'default' },
    ...mounts.map((m) => ({
      id: m.id,
      kind: 'markdown',
      name: basename(m.path),
      status: 'read-only'
    })),
    ...servers
      .filter((server) => isMcpServerOnInWorkspace(server.workspaces, key))
      .map((server) => ({
        id: `mcp:${server.id}`,
        kind: 'mcp',
        name: server.name,
        status: server.keyMissing ? 'unavailable' : 'native MCP'
      }))
  ]
}
