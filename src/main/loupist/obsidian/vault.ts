import { constants } from 'node:fs'
import { mkdir, opendir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { AgentSessionMcpServer } from '../../../shared/agent-session/options/protocol/agent-session-mcp'
import { ORCA_MCP_SOURCE } from '../../../shared/agent-session/view/agent-session-mcp-server-presentation'
import { lstat, realpath, open } from '../../filesystem/asar-transparent-fs'
import { isDescendantOrEqualExact } from '../../filesystem/local-file-io/filesystem-path-containment'
import {
  LOCAL_READ_OPEN_FLAGS,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'
import { isWindowsUnusableEntryName } from '../../filesystem/windows-entry-name'

export class VaultError extends Error {}
export function requireVault(value: unknown, reason = 'outside_scope'): asserts value {
  if (!value) {
    throw new VaultError(reason)
  }
}

const maxBytes = 64 * 1024
export function safeName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 240 &&
    name === name.trim() &&
    !name.startsWith('.') &&
    !name.endsWith('.') &&
    !/[\\/:<>|"?*%\p{Cc}]/u.test(name) &&
    !/\.asar$/i.test(name) &&
    !isWindowsUnusableEntryName(name)
  )
}

export function isNote(name: string): boolean {
  return safeName(name) && /\.md$/i.test(name)
}

type Scope = Readonly<{
  id: string
  source: string
  label: string
  folder: string
  signal: AbortSignal
}>
type Local = Readonly<{ directory: string; identity: string }> &
  ({ kind: 'local'; allowCreate?: boolean } | { kind: 'new-vault'; name: string })
type Mcp = {
  kind: 'mcp'
  status: () => Pick<AgentSessionMcpServer, 'name' | 'status' | 'source' | 'orca' | 'orcaChange'>
  serverId: string
  server: string
  client: Pick<Client, 'listTools' | 'callTool'>
}
export type VaultRoute = Scope & Readonly<Local | Mcp>

export function validateScope(route: VaultRoute) {
  requireVault(route.folder === '' || route.folder.split('/').every(safeName))
  if (route.kind === 'new-vault') {
    requireVault(route.folder === '' && safeName(route.name))
  }
  if (route.kind === 'mcp') {
    const status = route.status()
    requireVault(
      status.name === route.server &&
        status.source === ORCA_MCP_SOURCE &&
        route.serverId &&
        status.orca?.id === route.serverId &&
        status.status === 'connected' &&
        !status.orcaChange,
      'server_unavailable'
    )
  }
}

// Call only for the canonical folder the host has already authorized.
export async function pinLocalFolder(directory: string) {
  requireVault(
    isAbsolute(directory) &&
      normalize(directory) === directory &&
      dirname(directory) !== directory &&
      !/^[\\/]{2}/.test(directory) &&
      directory.split(sep).every((part) => !part.startsWith('.') && !/\.asar$/i.test(part))
  )
  const stat = await lstat(directory)
  requireVault(stat.isDirectory() && stat.ino && (await realpath(directory)) === directory)
  return { directory, identity: [stat.dev, stat.ino, stat.birthtimeMs].join(':') }
}

async function checkedPath(route: Local, name: string, check: () => void) {
  check()
  const folder = await pinLocalFolder(route.directory)
  requireVault(folder.identity === route.identity, 'folder_changed')
  const path = join(folder.directory, name)
  requireVault(
    !name ||
      (safeName(name) &&
        basename(path) === name &&
        isDescendantOrEqualExact(path, folder.directory))
  )
  check()
  return path
}

export function vaultPath(route: VaultRoute, name: string) {
  return route.folder ? `${route.folder}/${name}` : name
}

async function localRead(route: Local, name: string, check: () => void) {
  const path = await checkedPath(route, name, check)
  const file = await lstat(path)
  requireVault(
    file.isFile() && file.nlink === 1 && file.ino && file.size <= maxBytes,
    'unreadable_note'
  )
  check()
  const handle = await open(path, LOCAL_READ_OPEN_FLAGS | (constants.O_NOFOLLOW ?? 0))
  try {
    const actual = await handle.stat()
    requireVault(
      actual.isFile() && actual.nlink === 1 && actual.dev === file.dev && actual.ino === file.ino
    )
    await checkedPath(route, name, check)
    const bytes = await readLocalFileBounded(handle, maxBytes, actual.size)
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } finally {
    await handle.close()
  }
}

export async function createOnly(
  route: VaultRoute,
  name: string,
  content: string,
  check: () => void
) {
  requireVault(route.kind !== 'mcp')
  requireVault(
    route.kind === 'new-vault' ? name === route.name : route.allowCreate === true && isNote(name)
  )
  const path = await checkedPath(route, name, check)
  check()
  try {
    if (route.kind === 'new-vault') {
      await mkdir(path, { mode: 0o700 })
    } else {
      const handle = await open(path, 'wx', 0o600)
      try {
        await checkedPath(route, name, check)
        await handle.writeFile(content)
      } finally {
        await handle.close()
      }
    }
    return 'created'
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
    if (route.kind === 'local' && (await localRead(route, name, check)) === content) {
      return 'unchanged'
    }
    throw new VaultError('conflict')
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Local REST API with MCP 5.6.0, ef36bf3a. Never pass through arbitrary tool names.
async function mcpAccess(route: VaultRoute & Mcp, check: () => void, signal: AbortSignal) {
  const options = { signal, timeout: 10000 }
  const { tools, nextCursor } = await route.client.listTools({}, options)
  check()
  requireVault(!nextCursor, 'incomplete_tool_list')
  for (const name of ['vault_list', 'vault_read']) {
    const matches = tools.filter((tool) => tool.name === name)
    const tool = matches[0]
    const path = tool?.inputSchema.properties?.path
    const required = tool?.inputSchema.required ?? []
    requireVault(
      matches.length === 1 &&
        tool?.annotations?.readOnlyHint === true &&
        tool.annotations.destructiveHint !== true &&
        record(path) &&
        path.type === 'string' &&
        required.every((key) => key === 'path') &&
        (name !== 'vault_read' || required.includes('path')),
      'unsupported_tools'
    )
  }
  async function call(name: 'vault_list' | 'vault_read', path: string) {
    check()
    const result = await route.client.callTool({ name, arguments: { path } }, undefined, options)
    check()
    const blocks = result.content
    requireVault(
      !result.isError &&
        Array.isArray(blocks) &&
        blocks.length === 1 &&
        blocks[0].type === 'text' &&
        typeof blocks[0].text === 'string' &&
        blocks[0].text.length <= 256 * 1024,
      'server_unavailable'
    )
    const data: unknown = JSON.parse(blocks[0].text)
    requireVault(record(data), 'invalid_response')
    return data
  }
  return call
}

export async function accessVault(route: VaultRoute, check: () => void, signal: AbortSignal) {
  check()
  requireVault(route.kind !== 'new-vault')
  const call = route.kind === 'mcp' ? await mcpAccess(route, check, signal) : null
  return {
    async list() {
      const names: string[] = []
      let marker = false
      if (call) {
        const { files } = await call('vault_list', route.folder)
        requireVault(
          Array.isArray(files) && files.every((file) => typeof file === 'string'),
          'invalid_response'
        )
        names.push(...files.slice(0, 129))
      } else if (route.kind === 'local') {
        const dir = await opendir(await checkedPath(route, '', check))
        for await (const entry of dir) {
          check()
          if (entry.isDirectory() && entry.name === '.obsidian' && !route.folder) {
            marker = true
          }
          names.push(entry.isDirectory() ? `${entry.name}/` : entry.isFile() ? entry.name : '')
          if (names.length > 128) {
            break
          }
        }
        await checkedPath(route, '', check)
      }
      check()
      const sample = names.slice(0, 128).sort()
      return {
        notes: sample.filter(isNote),
        folders: sample
          .filter((name) => name.endsWith('/') && safeName(name.slice(0, -1)))
          .slice(0, 8),
        limited: names.length > 128,
        marker
      }
    },
    async read(name: string) {
      requireVault(isNote(name))
      const path = vaultPath(route, name)
      let content: unknown
      if (call) {
        const data = await call('vault_read', path)
        requireVault(data.path === path, 'wrong_note')
        content = data.content
      } else {
        requireVault(route.kind === 'local')
        content = await localRead(route, name, check)
      }
      check()
      requireVault(
        typeof content === 'string' &&
          !content.includes('\0') &&
          Buffer.byteLength(content) <= maxBytes,
        'unreadable_note'
      )
      return content
    }
  }
}
