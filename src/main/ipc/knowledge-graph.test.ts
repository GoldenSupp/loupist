import { expect, it } from 'vitest'
import type { GraphUpdate, PublishedGraphPacket } from '../../shared/knowledge-graph'
import type { PortfolioTarget } from '../../shared/portfolio/desktop'
import { createGraphChannel } from './knowledge-graph'

const target: PortfolioTarget = {
  paneTabId: 'pane',
  sessionTabId: 'chat',
  sessionId: 'owned-session',
  agent: 'codex',
  viewer: 'owner',
  workspace: 'folder:work',
  kind: 'project',
  owner: 'project'
}
const scope = {
  viewer: 'owner',
  workspace: 'folder:work',
  kind: 'project' as const,
  owner: 'project',
  sessionId: 'owned-session',
  host: 'local' as const,
  view: 'world' as const,
  epoch: '7'
}
const packet: PublishedGraphPacket = {
  current: scope,
  revision: '4',
  nodes: [],
  edges: [],
  citations: [],
  snapshot: { schemaVersion: 1, scope, revision: '4', nodes: [], edges: [] }
}

it('never forwards a deferred publication after withdrawal or reuses a replaced lease', async () => {
  const updates: GraphUpdate[] = []
  const shutdown = new AbortController()
  const leases: AbortSignal[] = []
  let lateDelivery: () => void = () => {}
  let withdrawFirst: () => void = () => {}
  let release: () => void = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const channel = createGraphChannel(
    (_target, current, close) => ({ signal: shutdown.signal, current, close }),
    () => true,
    (update) => updates.push(update),
    async ({ signal }, deliver, withdraw) => {
      leases.push(signal)
      deliver(packet)
      if (leases.length === 1) {
        withdrawFirst = withdraw
        await pending
        deliver(packet)
      } else {
        lateDelivery = () => deliver(packet)
      }
      return true
    },
    shutdown.signal,
    () => {}
  )
  const prepare = (sequence: number) =>
    channel.request({ action: 'prepare', target, view: 'world', sequence })
  const first = await prepare(1)
  const opening = channel.request({ action: 'subscribe', id: first })
  expect(updates).toEqual([])
  withdrawFirst()
  expect(leases[0].aborted).toBe(true)
  const second = await prepare(2)
  expect(first).not.toBe(second)
  expect(await channel.request({ action: 'subscribe', id: second })).toBe(true)
  release()
  expect(await opening).toBe(false)
  expect(await prepare(1)).toBeNull()
  await channel.request({ action: 'close', id: first })
  expect(leases[1].aborted).toBe(false)
  expect(updates.map((row) => row.packet?.revision ?? null)).toEqual([null, '4'])
  lateDelivery()
  expect(leases[1].aborted).toBe(true)
  shutdown.abort()
  expect(updates.map((row) => row.packet?.revision ?? null)).toEqual([null, '4', null])
})

it('rejects extra renderer authority and a packet belonging to a different session', async () => {
  const updates: GraphUpdate[] = []
  const shutdown = new AbortController()
  const channel = createGraphChannel(
    (_target, current, close) => ({ signal: shutdown.signal, current, close }),
    () => true,
    (update) => updates.push(update),
    async (_lease, deliver) => {
      deliver({ ...packet, current: { ...scope, sessionId: 'another-session' } })
      return true
    },
    shutdown.signal,
    () => {}
  )
  const open = { action: 'prepare', target, view: 'world', sequence: 1 }
  expect(await channel.request({ ...open, target: { ...target, pins: [] } })).toBeNull()
  expect(await channel.request({ ...open, grant: {} })).toBeNull()
  const id = await channel.request(open)
  expect(await channel.request({ action: 'subscribe', id })).toBe(false)
  expect(updates.map((row) => row.packet)).toEqual([null])
  shutdown.abort()
})
