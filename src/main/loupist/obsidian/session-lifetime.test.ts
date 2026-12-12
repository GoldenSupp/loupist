import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, onTestFinished, test } from 'vitest'
import { registerObsidianTool, type ObsidianHost } from './obsidian-tool'
import { createObsidianSessionLifetime } from './session-lifetime'
import { pinLocalFolder, type VaultRoute } from './vault'

async function fixture() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'obsidian-lifetime-')))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'Example'))
  const pin = await pinLocalFolder(directory)
  const scope = Object.freeze({
    hostId: 'local',
    stateDirectory: directory,
    sessionId: 'chat',
    workspaceId: 'workspace',
    provider: 'agent',
    fence: 1
  })
  const events = {
    removed: new AbortController(),
    disconnected: new AbortController(),
    sessionEnded: new AbortController(),
    workspaceChanged: new AbortController(),
    instanceChanged: new AbortController()
  }
  const grants: { scope: typeof scope; route: VaultRoute }[] = []
  const lifetime = createObsidianSessionLifetime(
    scope,
    {
      sessionEnded: events.sessionEnded.signal,
      workspaceChanged: events.workspaceChanged.signal,
      instanceChanged: events.instanceChanged.signal
    },
    () => grants
  )
  const signal = lifetime.sourceSignal(
    'selected',
    events.removed.signal,
    events.disconnected.signal
  )
  const route = Object.freeze({
    ...pin,
    kind: 'local' as const,
    source: 'selected',
    id: 'files',
    label: 'Selected',
    folder: '',
    signal
  })
  grants.push({ scope, route }, { scope, route: Object.freeze({ ...route, id: 'alias' }) })
  const host: ObsidianHost = {
    signal: lifetime.signal,
    routes: () => lifetime.verifiedGrants().map((grant) => grant.route),
    disconnect: lifetime.disconnect,
    confirm: async () => true
  }
  const server = new McpServer({ name: 'host', version: '1' })
  const client = new Client({ name: 'agent', version: '1' })
  onTestFinished(async () => {
    await client.close()
    await server.close()
  })
  registerObsidianTool(server, host)
  const [agent, transport] = InMemoryTransport.createLinkedPair()
  await server.connect(transport)
  await client.connect(agent)
  const run = (action: string, id = 'files') =>
    client.callTool({ name: 'loupist_obsidian', arguments: { action, route: id } })
  return { events, grants, lifetime, host, route, run }
}

test.each(['removed', 'workspaceChanged'] as const)(
  '%s cancels discovery after the final route snapshot',
  async (event) => {
    const { events, grants, host, run } = await fixture()
    if (event === 'workspaceChanged') {
      // An empty result must still honor the owner signal independently of any route.
      grants.length = 0
    }
    const routes = host.routes
    host.authorize = async () => {
      host.routes = () => {
        const snapshot = routes()
        queueMicrotask(() => events[event].abort())
        return snapshot
      }
    }
    expect(await run('discover')).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'revoked' }]
    })
  }
)

test.each([
  'removed',
  'disconnected',
  'sessionEnded',
  'workspaceChanged',
  'instanceChanged',
  'alias'
] as const)('%s withdraws the grant before a sampled result can escape', async (event) => {
  const { events, lifetime, host, route, run } = await fixture()
  expect((await run('connect')).isError).toBeFalsy()
  const sampled = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let checks = 0
  host.authorize = async () => {
    if (++checks === 2) {
      sampled.resolve()
      await release.promise
    }
  }
  const pending = run('inspect')
  await sampled.promise
  try {
    if (event === 'alias') {
      expect((await run('disconnect', 'alias')).isError).toBeFalsy()
    } else {
      events[event].abort()
    }
    expect(route.signal.aborted).toBe(true)
    expect(lifetime.verifiedGrants()).toEqual([])
    expect(lifetime.signal.aborted).toBe(
      ['sessionEnded', 'workspaceChanged', 'instanceChanged'].includes(event)
    )
  } finally {
    release.resolve()
  }
  expect(await pending).toEqual({ isError: true, content: [{ type: 'text', text: 'revoked' }] })
  expect((await run('connect')).isError).toBe(true)
})

test('an old launch cannot disconnect a replacement with identical source and route IDs', async () => {
  const first = await fixture()
  const second = await fixture()
  expect((await first.run('connect')).isError).toBeFalsy()
  expect(await second.run('inspect')).toMatchObject({
    isError: true,
    content: [{ text: 'connect_first' }]
  })
  expect((await second.run('connect')).isError).toBeFalsy()
  first.events.removed.abort()
  second.lifetime.disconnect(first.route)
  expect(second.route.signal.aborted).toBe(false)
  expect(await second.run('inspect')).toMatchObject({
    content: [{ text: expect.stringContaining('"folders":["Example/"]') }]
  })
})

test('restoring the same grants after observed removal cannot restore consent', async () => {
  const { grants, lifetime, route, run } = await fixture()
  expect((await run('connect')).isError).toBeFalsy()
  const previous = grants.splice(0)
  expect(lifetime.verifiedGrants()).toEqual([])
  expect(route.signal.aborted).toBe(true)
  grants.push(...previous)
  expect(lifetime.verifiedGrants()).toEqual([])
  expect((await run('inspect')).isError).toBe(true)
})
