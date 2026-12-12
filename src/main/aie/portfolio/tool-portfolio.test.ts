import { expect, it } from 'vitest'
import type { PortfolioScope } from '../../../shared/portfolio/portfolio'
import type { PortfolioAuthority } from './portfolio-adapter'
import { createToolPortfolio, type PortfolioTransport } from './tool-portfolio'

const row = {
  positionId: 'lot',
  name: 'Example',
  assetId: null,
  market: null,
  currency: null,
  quantity: { value: '2.00', scale: 2 },
  unit: 'shares',
  valuation: { amount: { value: '0.00', scale: 2 }, unit: 'USD', currency: 'USD', observedUs: 90 }
}

type Delivery = Awaited<ReturnType<PortfolioTransport['requestSnapshot']>>

function feed(change: Partial<PortfolioScope> = {}) {
  const scope: PortfolioScope = {
    viewer: 'viewer',
    host: 'runtime:lab',
    kind: 'project',
    owner: 'owner',
    workspace: 'folder:alpha',
    instance: 'one',
    sessionId: 'session_1',
    accountId: 'account',
    mode: 'paper',
    sourceId: 'feed',
    routeId: 'positions',
    origin: 'tool',
    grantId: 'private',
    stream: 'first',
    ...change
  }
  const permission = new AbortController()
  const grant = { scope, signal: permission.signal }
  const session: PortfolioAuthority['session'] = {
    viewer: scope.viewer,
    kind: scope.kind,
    owner: scope.owner,
    instance: scope.instance,
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    entityId: scope.sessionId,
    executionHostId: scope.host,
    worktreeId: scope.workspace
  }
  const requests: { signal: AbortSignal; finish: (delivery: Delivery) => void }[] = []
  const streams: {
    signal: AbortSignal
    send: (delivery: Delivery) => void
    lost: () => void
  }[] = []
  const transport: PortfolioTransport = {
    requestSnapshot(signal) {
      return new Promise((finish) => requests.push({ signal, finish }))
    },
    subscribe(signal, send, lost) {
      streams.push({ signal, send, lost })
    }
  }
  const active = {
    grant,
    session,
    transport,
    catalogHost: scope.host,
    source: { ...scope },
    paneTabId: 'pane',
    sourceLabel: 'Approved feed'
  }
  function frame(revision: number, observedUs: number, delta = false, patch = {}) {
    const data = {
      object: {
        sourceId: 'feed',
        objectId: 'lot',
        revision: `v${revision}`,
        representation: 'raw'
      },
      revision,
      observedUs,
      mode: scope.mode,
      accountId: scope.accountId,
      stream: scope.stream,
      ...(delta
        ? { kind: 'delta', baseRevision: revision - 1, upserts: [row], removed: [] }
        : { kind: 'snapshot', complete: true, holdings: [row] }),
      ...patch
    }
    return {
      receipt: { grant, revision, observedUs, authoritative: !delta },
      body: new TextEncoder().encode(JSON.stringify(data))
    }
  }
  let time = 110
  const book = createToolPortfolio(
    grant,
    () => active,
    () => time,
    ['USD']
  )!
  return { active, permission, requests, streams, frame, book, advance: () => time++ }
}

it('keeps local observation passive and orders a delayed read against the stream', async () => {
  const { book, requests, streams, frame, advance } = feed()
  const unsubscribe = book.subscribe(() => {})
  expect(book.read(20)?.status).toBe('awaiting-snapshot')
  expect(book.report(20)).toBeNull()
  expect([requests.length, streams.length]).toEqual([0, 0])
  book.connect()
  const result = book.requestSnapshot()
  const { send } = streams[0]
  send(frame(2, 100))
  send(frame(3, 101, true))
  send(frame(3, 101, true))
  requests[0].finish(frame(1, 99))
  expect(await result).toBe('stale')
  expect(book.report(20)).toMatchObject({
    paneTabId: 'pane',
    sourceLabel: 'Approved feed',
    agent: 'codex',
    current: { origin: 'tool', mode: 'paper' },
    view: {
      head: { revision: 3, object: { sourceId: 'feed', revision: 'v3' } },
      positions: [{ valuationStatus: 'current', unrealizedPnlStatus: 'missing' }]
    }
  })
  advance()
  expect(book.report(20)?.view.positions[0].valuationStatus).toBe('stale')
  send(frame(3, 101, true, { upserts: [] }))
  expect(book.report(20)).toBeNull()
  send(frame(4, 104, false, { holdings: [{ ...row, valuation: null }] }))
  expect(book.report(20)?.view.positions[0].valuationStatus).toBe('missing')
  unsubscribe()
  const leave = book.subscribe(() => {})
  await Promise.resolve()
  expect(book.signal.aborted).toBe(false)
  leave()
  await Promise.resolve()
  expect(streams[0].signal.aborted).toBe(true)
})

it('fences old callbacks and requires a covering snapshot after gaps and reconnect', async () => {
  const { book, streams, requests, frame } = feed()
  book.connect()
  const old = streams[0]
  old.send(frame(1, 95))
  const result = book.requestSnapshot()
  old.send(frame(4, 105, true))
  old.lost()
  expect(requests[0].signal.aborted).toBe(true)
  expect(book.read(20)?.positions).toEqual([])
  book.connect()
  old.lost()
  old.send(frame(9, 109))
  requests[0].finish(frame(10, 110))
  expect(await result).toBe('denied')
  const { send } = streams[1]
  send(frame(3, 106))
  send(frame(4, 105))
  expect(book.read(20)?.status).toBe('needs-snapshot')
  send(frame(5, 106, false, { holdings: [] }))
  expect(book.report(20)?.view).toMatchObject({ head: { revision: 5 }, positions: [] })
  expect([requests.length, streams.length]).toEqual([1, 2])
})

it('isolates the grant and destination even with identical source and account IDs', async () => {
  const paper = feed()
  const live = feed({ mode: 'live', instance: 'two', routeId: 'other' })
  expect(feed({ origin: 'conversation', accountId: null }).book).toBeNull()
  paper.book.connect()
  live.book.connect()
  paper.streams[0].send(paper.frame(1, 100))
  live.streams[0].send(live.frame(1, 100))
  const other = live.frame(2, 101)
  paper.streams[0].send({ ...paper.frame(2, 101), receipt: other.receipt })
  expect(paper.book.report(0)?.view.head?.revision).toBe(1)
  const pending = paper.book.requestSnapshot()
  paper.active.paneTabId = 'retargeted'
  paper.requests[0].finish(paper.frame(2, 102))
  expect(await pending).toBe('denied')
  expect(paper.streams[0].signal.aborted).toBe(true)
  expect(live.book.report(0)?.current.mode).toBe('live')
  const late = live.book.requestSnapshot()
  live.permission.abort()
  expect(live.requests[0].signal.aborted).toBe(true)
  expect(await late).toBe('denied')
  live.requests[0].finish(other)
  live.streams[0].send(other)
  expect(live.book.report(0)).toBeNull()
})

it('keeps one recovery history per grant and rejects deltas on the snapshot channel', async () => {
  const { book, active, requests, frame } = feed()
  const snapshot = book.requestSnapshot()
  requests[0].finish(frame(1, 100))
  expect(await snapshot).toBe('applied')
  const delta = book.requestSnapshot()
  requests[1].finish(frame(2, 105, true))
  expect(await delta).toBe('invalid')
  expect(book.read(0)?.status).toBe('needs-snapshot')
  book.close()
  expect(
    createToolPortfolio(
      active.grant,
      () => active,
      () => 110
    )
  ).toBeNull()
})

it('revokes the published report when an approved transport is replaced under the same IDs', () => {
  const { book, active, streams, frame } = feed()
  book.connect()
  streams[0].send(frame(1, 100))
  const published = book.report(0)!
  active.transport = { ...active.transport }
  streams[0].send(frame(2, 101))
  expect(published.signal.aborted).toBe(true)
  expect(streams[0].signal.aborted).toBe(true)
  expect(book.read(0)).toBeNull()
})

it('applies trusted recovery bounds even when the body cannot be decoded or trusted', () => {
  const { book, streams, frame } = feed()
  book.connect()
  const { send } = streams[0]
  send(frame(1, 91))
  const bad = frame(6, 105)
  const oversized = new Uint8Array(1024 * 1024 + 1).fill(32)
  oversized.set(bad.body)
  send({ ...bad, body: oversized })
  send(frame(5, 105))
  expect(book.report(0)).toBeNull()
  send(frame(6, 105))
  expect(book.report(0)?.view.head?.revision).toBe(6)
  const forged = frame(7, 106, false)
  send({ ...forged, body: new Uint8Array([255]) })
  expect(book.read(0)?.status).toBe('needs-snapshot')
  send(frame(8, 107))
  const object = { sourceId: 'other', objectId: 'lot', revision: 'v9', representation: 'raw' }
  send(frame(9, 108, true, { object }))
  expect(book.report(0)).toBeNull()
})

it('rejects invalid units, currencies and asserted asset links without inferring values', () => {
  const { book, streams, frame } = feed()
  book.connect()
  const { send } = streams[0]
  send(frame(1, 100))
  const changes = [{ unit: ' ' }, { currency: 'usd' }, { assetId: 'a'.repeat(32) }]
  let revision = 1
  for (const patch of changes) {
    revision++
    send(frame(revision, 101, false, { holdings: [{ ...row, ...patch }] }))
    expect(book.report(0)).toBeNull()
    send(frame(revision, 101))
    expect(book.report(0)?.view.head?.revision).toBe(revision)
  }
  const valuation = { ...row.valuation, currency: 'XXX' }
  send(frame(5, 102, false, { holdings: [{ ...row, valuation }] }))
  expect(book.report(0)?.view.positions[0]).toMatchObject({
    valuationStatus: 'unknown-currency',
    holding: { quantity: { value: '2.00', scale: 2 }, unit: 'shares', currency: null, valuation }
  })
})
