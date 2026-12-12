import type { BotToolServer } from '../../shared/bot-tools'
import { isAbsolute } from 'node:path'
import type { BotToolEntry } from '../bots/bot-tool-entry-extras'
import { isRunnableCommandAsync } from '../../shared/shell/command-resolution/cli-fs-reads'

/** Direct, per-session stdio only. A relay or a plugin must never turn into a plain command. */
export async function macLocalToolRefusal({ server, extras }: BotToolEntry) {
  if (extras.plugin !== undefined) {
    return 'plugin-unavailable'
  }
  if (extras.sharedProcess || 'url' in server) {
    return 'relay-or-network-unavailable'
  }
  if (Object.keys(server.env ?? {}).length) {
    return 'environment-unavailable'
  }
  if (
    !isAbsolute(server.command) ||
    !(await isRunnableCommandAsync(process.platform, server.command))
  ) {
    return 'executable-missing'
  }
  return null
}

export async function requireMacLocalTools(servers: readonly BotToolServer[]) {
  for (const server of servers) {
    const refusal = await macLocalToolRefusal({ server, extras: {} })
    if (refusal) {
      throw new Error(`Local MCP server unavailable (${refusal})`)
    }
  }
}
