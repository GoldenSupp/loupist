import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { sessionMcpLaunchTools } from './session-mcp-launch'

vi.mock(import('../startup/mac-local-build'), async (importOriginal) => ({
  ...(await importOriginal()),
  isolatedDesktop: true
}))

it('keeps Mac bot launches scoped to their bot without granting tools or a relay', async () => {
  const home = mkdtempSync(join(tmpdir(), 'mac-bot-launch-'))
  try {
    const record = { sessionId: 'chat', provider: 'codex', location: { workspaceId: 'folder:bot' } }
    const resolve = (hostMcpServers: boolean) =>
      sessionMcpLaunchTools({ id: 'bot-a', hostMcpServers }, record, home, {
        hostFolder: join(home, 'host'),
        relays: true,
        spawnToken: 'first'
      })
    for (const optedIn of [false, true]) {
      const { tools, launched } = await resolve(optedIn)
      expect(launched).toBeNull()
      expect(tools.botId).toBe('bot-a')
      expect(tools.servers).toEqual([])
      expect(tools.hostNames.size).toBe(0)
      expect(tools.env).toEqual({})
      expect(tools.commandEnv).toEqual({})
      expect(tools.front).toBeNull()
      expect(tools.usesRelay).toBe(false)
      let current = true
      const offer = tools.forLaunch('chat', () => current)
      expect(offer.canPublish('chat')).toBe(true)
      current = false
      expect(offer.canPublish('chat')).toBe(false)
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
