import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, onTestFinished, test, vi } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import {
  deliverHostMcpServers,
  deliverHostMcpServersBesideConfig,
  sessionHostMcpDelivered,
  noteSessionIgnoresHostMcp
} from '../../mcp-servers/session-host-mcp-delivery'
import { sessionMcpLaunchResolver } from '../../mcp-servers/session-mcp-launch-guard'
import { sessionMcpLaunchRead } from '../../mcp-servers/session-mcp-launch-read'
import { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import { AgentSessionRecordsChanged } from '../../runtime/agent-session/records/agent-session-records-changed'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../../runtime/construction/test-context/runtime-store-partial-fixture'
import type { ObsidianSessionContext } from './session'
import { registerObsidianLaunch, sessionToolSources } from './session-launch'
import type { ObsidianLaunchAuthority } from './session-owner'
import { pinLocalFolder, type VaultRoute } from './vault'

// The synthetic offer needs neither the credential relay nor the agent's on-disk settings.
vi.mock(
  '../../bots/tool-relay/bot-tool-relay',
  () => import('../../bots/tool-relay/bot-tool-relay-grants')
)
vi.mock('../../mcp-servers/agent-own-mcp-server-names', () => ({
  agentOwnMcpConfig: async () => ({
    names: [],
    bridged: [],
    disabledBridged: [],
    restrictedBridged: []
  })
}))

async function launch(
  sessionId: string,
  mode:
    | 'normal'
    | 'missing'
    | 'wrong'
    | 'shadowed'
    | 'unverified'
    | 'late'
    | 'creating'
    | 'managed'
    | 'direct-managed' = 'normal',
  delayed?: { started: () => void; release: Promise<void> }
) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'obsidian-grant-')))
  const server = new McpServer({ name: 'synthetic', version: '1' })
  const client = new Client({ name: 'synthetic', version: '1' })
  onTestFinished(async () => {
    await client.close()
    await server.close()
    await rm(directory, { recursive: true, force: true })
  })
  await mkdir(join(directory, '.obsidian'))
  const note = join(directory, 'Original.md')
  await writeFile(note, 'Synthetic excerpt')
  const record = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId }))
  const { workspaceId } = record.location
  const rows = [
    storeFolderWorkspace({ id: workspaceId, projectGroupId: 'group', folderPath: directory })
  ]
  const store = partialRuntimeStore({ getFolderWorkspaces: () => rows })
  const offer = await SessionMcpTools.for(
    {
      grant: async () => {
        throw new Error('unexpected relay')
      }
    },
    { bot: null, agent: record.provider },
    { host: { folder: directory, servers: [{ name: 'bridge', url: 'https://synthetic.invalid' }] } }
  )
  const transport = new AbortController()
  const changed = new AbortController()
  const ended = new AbortController()
  const instance = new AbortController()
  const base = Object.freeze({
    ...(await pinLocalFolder(directory)),
    id: 'files',
    label: 'Selected',
    kind: 'local' as const,
    allowCreate: mode === 'creating',
    source: 'one',
    folder: '',
    signal: transport.signal
  })
  const alias = Object.freeze({ ...base, id: 'alias', signal: new AbortController().signal })
  const routes: VaultRoute[] = [base, alias]
  const updates = new Set<() => void>()
  const records = new AgentSessionRecordsChanged()
  const paused = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const prompt = Promise.withResolvers<void>()
  const decision = Promise.withResolvers<boolean>()
  const state = { closed: false, prompts: 0, defer: false, pause: 0, signal: AbortSignal.abort() }
  const owner: ObsidianLaunchAuthority = Object.freeze({
    offer,
    scope: Object.freeze({
      sessionId,
      workspaceId,
      hostId: 'local',
      stateDirectory: directory,
      provider: record.provider,
      fence: 7
    }),
    spawnToken: mode === 'wrong' ? 'other' : 'spawn-owner',
    name: 'bridge',
    server,
    store,
    workspaceChanged: changed.signal,
    sessionEnded: ended.signal,
    instanceChanged: instance.signal,
    current: () => routes,
    onChange(listener: () => void) {
      updates.add(listener)
      return () => {
        updates.delete(listener)
      }
    },
    async confirm(route: VaultRoute) {
      state.signal = route.signal
      state.prompts++
      prompt.resolve()
      return state.defer ? decision.promise : true
    }
  })
  const context: ObsidianSessionContext = {
    store: {
      hostId: 'local',
      readOnly: false,
      isSessionUnreadable: () => false,
      requireWritableRecord: () => record,
      isSessionExplicitlyClosed: () => state.closed,
      onRecordsChanged(listener) {
        records.listeners.add(listener)
        return () => {
          records.listeners.delete(listener)
        }
      }
    },
    deps: {
      hostId: 'local',
      stateDirectory: directory,
      ...(mode === 'late'
        ? {
            resolveSessionObsidian: async () => {
              delayed?.started()
              await delayed?.release
              return owner
            }
          }
        : {}),
      resolveSessionToolServers: async () => {
        if (mode !== 'missing' && mode !== 'late') {
          registerObsidianLaunch(owner)
        }
        return offer
      },
      launchTools: {
        changed: async () => false,
        outdated: () => false,
        hostChanges: async () => new Map(),
        verifyHostServers: async (id, token, names) => {
          if (state.pause && --state.pause === 0) {
            paused.resolve()
            await release.promise
          }
          return (
            mode !== 'unverified' &&
            id === sessionId &&
            token === 'spawn-owner' &&
            names.length === 1 &&
            names[0] === 'bridge'
          )
        }
      }
    }
  }
  const source = sessionToolSources(context)
  const tools = await source.resolveToolServers?.(record, directory, false, 'spawn-owner')
  if (!tools) {
    throw new Error('missing offer')
  }
  const [agent, host] = InMemoryTransport.createLinkedPair()
  if (mode === 'managed' || mode === 'direct-managed') {
    const filtered =
      mode === 'managed'
        ? await deliverHostMcpServersBesideConfig(
            { record, toolServers: async () => tools },
            'pi',
            { env: {}, cwd: directory, hostOff: true }
          )
        : await deliverHostMcpServers(sessionId, 'Claude Code', tools, async () => [], true)
    expect(filtered.hostNames.size).toBe(0)
    expect(sessionHostMcpDelivered(sessionId)).toBe('ignored')
    const replay = await deliverHostMcpServers(
      sessionId,
      record.provider,
      tools,
      async () => [],
      false
    )
    expect(replay.hostNames.size).toBe(0)
    expect(sessionHostMcpDelivered(sessionId)).toBe('ignored')
  } else {
    noteSessionIgnoresHostMcp(sessionId, false)
    await deliverHostMcpServers(sessionId, record.provider, tools, async () =>
      mode === 'shadowed' ? { own: [], excluded: ['bridge'] } : []
    )
  }
  await server.connect(host)
  await client.connect(agent)
  const run = (action: string, route = 'files') =>
    client.callTool({ name: 'loupist_obsidian', arguments: { action, route, name: 'Original.md' } })
  const publish = () =>
    records.notify({
      records: { upsert: [[sessionId, '{}']], remove: [] },
      operations: { upsert: [], remove: [] },
      retiredClaimKeys: null,
      sessionTabs: state.closed
        ? { recorded: true, tabs: [], background: null, backgroundBackfilled: true }
        : null
    })
  return {
    context,
    owner,
    client,
    tools,
    run,
    record,
    routes,
    updates,
    records,
    publish,
    rows,
    state,
    changed,
    ended,
    instance,
    transport,
    paused,
    release,
    prompt,
    decision,
    note
  }
}

test.each([
  'missing',
  'wrong',
  'shadowed',
  'unverified',
  'creating',
  'managed',
  'direct-managed'
] as const)('%s launch cannot expose a tool', async (mode) => {
  const a = await launch(mode, mode)
  expect(a.records.listeners.size).toBe(0)
  expect(a.updates.size).toBe(0)
  expect(a.client.getServerCapabilities()?.tools).toBeUndefined()
})

test.each([
  'source removed',
  'source changed',
  'alias removed',
  'alias changed',
  'withdrawn',
  'disconnect',
  'workspace removed',
  'workspace changed',
  'closed',
  'lease',
  'instance',
  'replacement',
  'ignored',
  'session ended'
] as const)('%s cancels a sampled read without waiting for a late verifier', async (event) => {
  const a = await launch('first')
  const peer = await launch('second')
  expect((await a.run('connect')).isError).toBeFalsy()
  expect((await peer.run('connect')).isError).toBeFalsy()
  a.state.pause = 2
  const pending = a.run('read')
  await a.paused.promise
  try {
    switch (event) {
      case 'source removed':
        a.routes.length = 0
        break
      case 'source changed':
        a.routes[0] = Object.freeze({ ...a.routes[0], source: 'other' })
        break
      case 'alias removed':
        a.routes.pop()
        break
      case 'alias changed':
        a.routes[1] = Object.freeze({ ...a.routes[1], label: 'different' })
        break
      case 'withdrawn':
        a.transport.abort()
        break
      case 'disconnect':
        expect((await a.run('disconnect', 'alias')).isError).toBeFalsy()
        break
      case 'workspace removed':
        a.rows.length = 0
        a.changed.abort()
        break
      case 'workspace changed':
        a.record.location.workspaceId = 'other'
        a.publish()
        break
      case 'closed':
        a.state.closed = true
        a.publish()
        break
      case 'lease':
        a.record.lease.runtimeFence++
        a.publish()
        break
      case 'instance':
        a.instance.abort()
        break
      case 'replacement': {
        const replacement = agentSessionRecordFixture(
          agentSessionLeaseFixture({
            sessionId: 'first',
            runtimeFence: 8,
            reservedSpawnToken: 'next',
            claimStatus: 'reserved',
            handoffStage: 'new-owner-proving',
            ownerProcess: null
          })
        )
        const resolve = sessionMcpLaunchResolver(
          { store: { requireWritableRecord: () => replacement }, toolScope: a.context.deps },
          replacement,
          SessionMcpTools.none,
          'next'
        )
        const empty = await resolve(tmpdir(), false, false, () => {})
        await deliverHostMcpServers('first', 'claude', empty, async () => [])
        expect(sessionHostMcpDelivered('first')).toEqual(new Set())
        break
      }
      case 'ignored':
        noteSessionIgnoresHostMcp('first', true)
        break
      case 'session ended':
        a.ended.abort()
        break
    }
    if (event.startsWith('source') || event.startsWith('alias')) {
      a.updates.forEach((listener) => listener())
    }
    expect(a.state.signal.aborted).toBe(true)
    expect(await pending).toEqual({ isError: true, content: [{ type: 'text', text: 'revoked' }] })
  } finally {
    a.release.resolve()
  }
  expect(await peer.run('read')).toMatchObject({
    content: [{ text: expect.stringContaining('Synthetic excerpt') }]
  })
  expect(peer.state.prompts).toBe(1)
  expect(await readFile(a.note, 'utf8')).toBe('Synthetic excerpt')
})

test('transport close withdraws approval and releases both subscriptions', async () => {
  const a = await launch('transport')
  expect((await a.run('connect')).isError).toBeFalsy()
  a.state.pause = 2
  const failed = expect(a.run('read')).rejects.toThrow('Connection closed')
  await a.paused.promise
  try {
    await a.client.close()
    expect(a.state.signal.aborted).toBe(true)
    expect(a.records.listeners.size).toBe(0)
    expect(a.updates.size).toBe(0)
    await failed
  } finally {
    a.release.resolve()
  }
})

test('withdrawal wins over a late confirmation and restoring the same alias cannot restore access', async () => {
  const a = await launch('pending')
  a.state.defer = true
  const pending = a.run('connect')
  await a.prompt.promise
  const saved = a.routes.splice(1)
  a.updates.forEach((listener) => listener())
  expect(a.state.signal.aborted).toBe(true)
  expect(await pending).toEqual({ isError: true, content: [{ type: 'text', text: 'revoked' }] })
  a.routes.push(...saved)
  a.decision.resolve(true)
  expect((await a.run('read')).isError).toBe(true)
  expect(await a.run('discover')).toMatchObject({ content: [{ text: '{"choices":[]}' }] })
})

test('a late owner cannot register over a replacement with the same session and server names', async () => {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const pending = launch('race', 'late', { started: started.resolve, release: release.promise })
  await started.promise
  try {
    const next = await launch('race')
    const stale = await pending
    expect(stale.client.getServerCapabilities()?.tools).toBeUndefined()
    expect(stale.records.listeners.size).toBe(0)
    release.resolve()
    expect((await next.run('read')).isError).toBe(true)
    expect((await next.run('connect')).isError).toBeFalsy()
    expect((await next.run('read')).isError).toBeFalsy()
    expect(next.state.prompts).toBe(1)
  } finally {
    release.resolve()
  }
})

test('a stale config read and a read-only launch cannot replace the current delivery', async () => {
  const old = await launch('delivery')
  const config = Promise.withResolvers<string[]>()
  const pending = deliverHostMcpServers('delivery', 'claude', old.tools, () => config.promise)
  const current = await launch('delivery')
  expect((await current.run('connect')).isError).toBeFalsy()
  config.resolve([])
  await pending
  await sessionMcpLaunchRead.run('delivery', () =>
    deliverHostMcpServers('delivery', 'claude', SessionMcpTools.none, async () => [])
  )
  expect(current.state.signal.aborted).toBe(false)
  expect((await current.run('read')).isError).toBeFalsy()
})

test('a denied confirmation leaves both aliases unreadable', async () => {
  const a = await launch('decline')
  expect((await a.run('discover')).isError).toBeFalsy()
  expect((await a.run('inspect')).isError).toBe(true)
  a.state.defer = true
  const pending = a.run('connect')
  await a.prompt.promise
  expect((await a.run('read')).isError).toBe(true)
  expect((await a.run('inspect', 'alias')).isError).toBe(true)
  a.decision.resolve(false)
  expect(await pending).toMatchObject({ isError: true, content: [{ text: 'declined' }] })
  expect((await a.run('search')).isError).toBe(true)
  expect(a.state.prompts).toBe(1)
})

test.each([
  'shared',
  'shared-empty',
  'shared-managed',
  'direct',
  'direct-empty',
  'direct-managed',
  'owned'
] as const)(
  'a late %s offer for the previous spawn cannot withdraw the approved launch',
  async (kind) => {
    const sessionId = `survive-${kind}`
    const oldLease = agentSessionLeaseFixture({
      sessionId,
      claimStatus: 'reserved',
      handoffStage: 'new-owner-proving',
      ownerProcess: null,
      reservedSpawnToken: 'old-spawn',
      runtimeFence: kind === 'direct' ? 7 : 6
    })
    const old = agentSessionRecordFixture(oldLease)
    let live = old
    const ready = Promise.withResolvers<SessionMcpTools>()
    const offer = await SessionMcpTools.for(
      {
        grant: async () => {
          throw new Error('unexpected relay')
        }
      },
      { bot: null, agent: old.provider },
      {
        host: { folder: tmpdir(), servers: [{ name: 'bridge', url: 'https://synthetic.invalid' }] }
      }
    )
    const context: ObsidianSessionContext = {
      deps: {
        hostId: 'local',
        stateDirectory: tmpdir(),
        resolveSessionToolServers: async () => ready.promise
      },
      store: {
        hostId: 'local',
        readOnly: false,
        isSessionUnreadable: () => false,
        requireWritableRecord: () => live,
        isSessionExplicitlyClosed: () => false,
        onRecordsChanged: () => {
          throw new Error('stale launch subscribed')
        }
      }
    }
    const resolve = sessionMcpLaunchResolver(
      {
        ...sessionToolSources(context),
        store: context.store,
        toolScope: context.deps
      },
      old,
      SessionMcpTools.none,
      'old-spawn'
    )
    const pending = resolve(tmpdir(), false, false, () => {
      throw new Error('stale launch pinned')
    })
    const hostOff = kind.endsWith('managed')
    const earlier = kind.startsWith('shared')
      ? deliverHostMcpServersBesideConfig({ record: old, toolServers: () => pending }, 'pi', {
          env: {},
          cwd: tmpdir(),
          hostOff
        })
      : pending.then((tools) =>
          deliverHostMcpServers(
            sessionId,
            hostOff ? 'Claude Code' : 'Codex',
            tools,
            async () => [],
            hostOff ? true : undefined
          )
        )
    const next = await launch(sessionId)
    live = next.record
    expect((await next.run('connect')).isError).toBeFalsy()
    const receipt = sessionHostMcpDelivered(sessionId)
    expect(receipt).toEqual(new Set(['bridge']))
    if (kind === 'owned') {
      registerObsidianLaunch(
        Object.freeze({
          ...next.owner,
          offer,
          sessionEnded: AbortSignal.abort(),
          spawnToken: 'old-spawn',
          scope: Object.freeze({ ...next.owner.scope, fence: 6 })
        })
      )
    }
    ready.resolve(
      kind === 'shared-empty'
        ? SessionMcpTools.none
        : kind === 'direct-empty'
          ? SessionMcpTools.noneWithAbsentHostConfig
          : offer
    )
    const result = await earlier
    expect(result.hostNames.size).toBe(0)
    expect(result.hostMcpConfigAbsent).toBe(kind === 'direct-empty')
    expect(sessionHostMcpDelivered(sessionId)).toBe(receipt)
    expect(next.state.signal.aborted).toBe(false)
    expect(next.records.listeners.size).toBe(1)
    expect((await next.run('read')).isError).toBeFalsy()
    expect(next.state.prompts).toBe(1)
  }
)

test('an expired managed offer cannot invalidate the succeeding config read', async () => {
  const chat = await launch('config-race')
  const next = await SessionMcpTools.for(
    {
      grant: async () => {
        throw new Error('unexpected relay')
      }
    },
    { agent: 'codex', bot: null },
    {
      host: {
        folder: tmpdir(),
        servers: ['own', 'bridged', 'excluded', 'kept'].map((name) => ({
          name,
          url: 'https://synthetic.invalid'
        }))
      }
    }
  )
  const config = Promise.withResolvers<{ own: string[]; bridged: string[]; excluded: string[] }>()
  const old = chat.tools
  chat.record.lease.runtimeFence++
  const current = deliverHostMcpServers('config-race', 'Codex', next, () => config.promise, false)
  await deliverHostMcpServers('config-race', 'Claude Code', old, async () => [], true)
  config.resolve({ own: ['own'], bridged: ['bridged'], excluded: ['excluded'] })
  expect((await current).hostNames).toEqual(new Set(['kept']))
  expect(sessionHostMcpDelivered('config-race')).toEqual(new Set(['kept', 'bridged']))
})

test('an escaped preflight result cannot replace a live receipt or trigger managed refusal', async () => {
  const sessionId = 'preflight'
  const a = await launch(sessionId)
  expect((await a.run('connect')).isError).toBeFalsy()
  const receipt = sessionHostMcpDelivered(sessionId)
  const sources = sessionToolSources({
    ...a.context,
    deps: { ...a.context.deps, resolveSessionToolServers: async () => a.tools }
  })
  const preview = await sessionMcpLaunchRead.run(sessionId, async () =>
    sources.resolveToolServers?.(a.record, tmpdir(), false)
  )
  if (!preview) {
    throw new Error('missing preview')
  }
  expect(preview.hostNames).toEqual(new Set(['bridge']))
  await deliverHostMcpServers(sessionId, 'Claude Code', preview, async () => [], true)
  expect(sessionHostMcpDelivered(sessionId)).toBe(receipt)
  expect(a.state.signal.aborted).toBe(false)
  expect((await a.run('read')).isError).toBeFalsy()
})
