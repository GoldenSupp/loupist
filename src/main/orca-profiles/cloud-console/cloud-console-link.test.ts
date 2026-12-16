import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { acceptedTicketUrl, openOrcaCloudConsole } from './cloud-console-link'

describe('acceptedTicketUrl', () => {
  const allowed = ['https://console.orca.dev', 'https://login.onorca.dev']

  it('opens a ticket URL only on an allowed origin, without credentials, over http(s)', () => {
    const ticket = 'https://console.orca.dev/console/ticket?t=abc'
    expect(acceptedTicketUrl(ticket, allowed)).toBe(ticket)
    expect(acceptedTicketUrl('https://console.orca.dev.evil.test/console', allowed)).toBeNull()
    expect(acceptedTicketUrl('https://evil.test/?u=https://console.orca.dev', allowed)).toBeNull()
    expect(acceptedTicketUrl('https://user:pw@console.orca.dev/console', allowed)).toBeNull()
    expect(acceptedTicketUrl('http://console.orca.dev/console', allowed)).toBeNull()
    expect(acceptedTicketUrl('javascript:alert(1)', allowed)).toBeNull()
    expect(acceptedTicketUrl('file:///etc/passwd', allowed)).toBeNull()
    expect(acceptedTicketUrl({ url: ticket }, allowed)).toBeNull()
    expect(acceptedTicketUrl('not a url', allowed)).toBeNull()
  })
})

it('keeps the hosted console closed in a local build', async () => {
  const root = mkdtempSync(join(tmpdir(), 'loupist-console-'))
  const outbound: string[] = []
  try {
    vi.stubEnv('ORCA_CLOUD_API_URL', 'https://auth.example.test')
    vi.stubEnv('ORCA_CLOUD_CLIENT_ID', 'fixture')
    const result = await openOrcaCloudConsole(
      root,
      'home',
      async (url) => {
        outbound.push(url)
      },
      async (url) => {
        outbound.push(String(url))
        throw new Error('Unexpected console request')
      }
    )
    expect(result).toEqual({ status: 'unconfigured' })
    expect(outbound).toEqual([])
  } finally {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})
