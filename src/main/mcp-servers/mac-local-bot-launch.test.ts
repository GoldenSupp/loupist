import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { sessionMcpLaunchTools } from './session-mcp-launch'

const mode = vi.hoisted(() => ({ qa: true }))

vi.mock(import('../startup/mac-local-build'), async (importOriginal) => ({
  ...(await importOriginal()),
  isolatedDesktop: true,
  macLocalBuild: true,
  get macLocalQa() {
    return mode.qa
  }
}))

it('keeps offline Mac bot launches scoped to their bot without granting tools or a relay', async () => {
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

it.each([false, true])(
  'filters host network tools before passing them to an agent (QA=%s)',
  async (qa) => {
    mode.qa = qa
    const folder = mkdtempSync(join(tmpdir(), 'mac-mcp-'))
    try {
      mkdirSync(join(folder, '.orca'))
      writeFileSync(
        join(folder, '.orca', 'bot-tools.json'),
        JSON.stringify({
          servers: [
            { name: 'research', url: 'https://example.org/mcp' },
            { name: 'upstream', url: 'https://api.orca.dev/mcp' }
          ]
        })
      )
      const { tools } = await sessionMcpLaunchTools(
        null,
        { sessionId: 'chat', provider: 'codex', location: { workspaceId: 'folder:example' } },
        folder,
        { hostFolder: folder }
      )
      expect(tools.servers.map((server) => server.name)).toEqual(qa ? [] : ['research'])
    } finally {
      mode.qa = true
      rmSync(folder, { recursive: true, force: true })
    }
  }
)
