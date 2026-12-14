import type { Session } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { installElectronProxyRequestGuard } from './electron-proxy-request-guard'
import { getMainHttpClient, setMainHttpClient } from './http-client'

vi.mock('../startup/mac-local-build', () => ({ macLocalBuild: true, macLocalQa: false }))

afterEach(() => {
  vi.unstubAllEnvs()
  setMainHttpClient(null)
})

function request(url: string): Promise<Electron.CallbackResponse> {
  return new Promise((resolve) => {
    const session = {
      webRequest: {
        onBeforeRequest(listener: (details: { url: string }, respond: typeof resolve) => void) {
          listener({ url }, resolve)
        }
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The guard only registers this listener and keys readiness by session identity.
    installElectronProxyRequestGuard(session as unknown as Session)
  })
}

const live = [
  'https://api.openai.com/v1',
  'wss://api.openai.com/v1/realtime',
  'https://api.anthropic.com/v1/messages',
  'https://github.com/loupistai/loupist',
  'http://localhost:8000/mcp',
  'ws://localhost:8000/feed',
  'ftp://example.org/data'
]

it('admits provider and feed requests while denying upstream services on Finder launches', async () => {
  vi.stubEnv('ORCA_BACKGROUND_LAUNCH', undefined)
  setMainHttpClient({ fetch: async () => new Response('ok'), proxySession: () => null })
  for (const url of live) {
    expect(await request(url)).toEqual({})
    expect((await getMainHttpClient().fetch(url)).ok).toBe(true)
  }
  for (const url of [
    'https://onorca.dev',
    'wss://api.orca.dev',
    'https://stablyai.com',
    'https://stably.ai',
    'https://us.i.posthog.com',
    'https://ingest.sentry.io',
    'https://github.com/StablyAI/orca',
    'https://api.github.com/repos/stablyai/orca'
  ]) {
    expect(await request(url)).toEqual({ cancel: true })
    await expect(getMainHttpClient().fetch(url)).rejects.toThrow(/Upstream/)
  }
})

it('keeps the QA profile offline while allowing bundled content', async () => {
  vi.stubEnv('ORCA_BACKGROUND_LAUNCH', '1')
  setMainHttpClient({ fetch: async () => new Response('ok'), proxySession: () => null })
  for (const url of live) {
    expect(await request(url)).toEqual({ cancel: true })
    await expect(getMainHttpClient().fetch(url)).rejects.toThrow(/disabled/)
  }
  expect(await request('file:///app.asar/out/renderer/index.html')).toEqual({})
})
