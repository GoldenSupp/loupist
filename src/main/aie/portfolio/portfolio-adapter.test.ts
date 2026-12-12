import { expect, it } from 'vitest'
import type { PortfolioScope } from '../../../shared/portfolio/portfolio'
import { createConversationPortfolio } from './conversation-portfolio'
import { createPortfolioAdapter, type PortfolioAuthority } from './portfolio-adapter'

function authority(change: Partial<PortfolioScope> = {}) {
  const scope: PortfolioScope = {
    viewer: 'viewer',
    owner: 'owner',
    kind: 'project',
    workspace: 'folder:alpha',
    instance: 'one',
    host: 'ssh:lab',
    sessionId: 'session_1',
    sourceId: 'feed',
    accountId: 'paper1',
    routeId: 'positions',
    grantId: 'one',
    stream: 'first',
    mode: 'paper',
    origin: 'tool',
    ...change
  }
  const controller = new AbortController()
  const active: PortfolioAuthority = {
    grant: { scope, signal: controller.signal },
    catalogHost: scope.host,
    session: {
      viewer: scope.viewer,
      owner: scope.owner,
      kind: scope.kind,
      instance: scope.instance,
      contentType: 'agent-session',
      agentSessionAgent: 'codex',
      entityId: scope.sessionId,
      worktreeId: scope.workspace,
      executionHostId: scope.host
    },
    source: { ...scope }
  }
  return { active, controller }
}

const lot = {
  positionId: 'lot',
  assetId: null,
  name: 'Example',
  market: null,
  currency: null,
  quantity: { value: '2.00', scale: 2 },
  unit: 'shares',
  valuation: null
}

function snapshot(revision: number, observedUs: number) {
  return {
    revision,
    observedUs,
    kind: 'snapshot',
    complete: true,
    object: {
      sourceId: 'feed',
      objectId: 'book',
      revision: String(revision),
      representation: 'v1'
    },
    accountId: 'paper1',
    mode: 'paper',
    stream: 'first',
    holdings: [lot]
  }
}

it('requires a complete authoritative snapshot covering both trusted bounds after malformed data', () => {
  const { active } = authority()
  const { grant } = active
  const adapter = createPortfolioAdapter(grant, () => active)!
  function send(
    revision: number,
    observedUs: number,
    input: unknown = snapshot(revision, observedUs),
    authoritative = true
  ) {
    return adapter.ingest({ grant, revision, observedUs, authoritative }, input, 120)
  }
  expect(send(1, 100)).toBe('applied')
  const forged = {
    grant: { ...grant },
    revision: Number.MAX_SAFE_INTEGER,
    observedUs: 119,
    authoritative: true
  }
  expect(adapter.ingest(forged, null, 120)).toBe('denied')
  expect(adapter.read(120, 10)?.positions).toHaveLength(1)
  expect(
    send(4, 104, {
      ...snapshot(4, 104),
      holdings: [{ ...lot, quantity: { value: '1e2', scale: 0 } }]
    })
  ).toBe('invalid')
  expect(adapter.read(120, 10)).toMatchObject({
    status: 'needs-snapshot',
    positions: [],
    head: { revision: 1 }
  })
  adapter.disconnect()
  expect(send(2, 101)).toBe('needs-snapshot')
  expect(send(8, 110, snapshot(999, 119))).toBe('invalid')
  expect(send(4, 116)).toBe('needs-snapshot')
  expect(send(7, 116)).toBe('needs-snapshot')
  expect(send(8, 115)).toBe('needs-snapshot')
  expect(send(8, 116, snapshot(8, 116), false)).toBe('needs-snapshot')
  expect(send(8, 116)).toBe('applied')
  adapter.disconnect()
  expect(send(8, 116)).toBe('duplicate')
  expect(adapter.read(120, 10)?.positions).toEqual([])
  expect(send(9, 117)).toBe('applied')
})

it('retires the exhausted handle and requires a newly authorized stream and snapshot', () => {
  let { active } = authority()
  const { grant } = active
  const adapter = createPortfolioAdapter(grant, () => active)!
  const receipt = { grant, revision: Number.MAX_SAFE_INTEGER, observedUs: 100, authoritative: true }
  expect(adapter.ingest(receipt, snapshot(receipt.revision, 100), 100)).toBe('rotate-required')
  expect(adapter.read(100, 10)).toBeNull()
  active = authority({ grantId: 'two' }).active
  expect(adapter.rotate(active.grant)).toBeNull()
  active = authority({ grantId: 'two', stream: 'second' }).active
  active.session.agentSessionAgent = 'claude'
  expect(adapter.rotate(active.grant)).toBeNull()
  active.session.agentSessionAgent = 'codex'
  const next = adapter.rotate(active.grant)!
  expect(adapter.rotate(active.grant)).toBeNull()
  expect(next.read(100, 10)?.status).toBe('awaiting-snapshot')
  expect(next.ingest(receipt, null, 100)).toBe('denied')
  expect(
    next.ingest(
      { ...receipt, grant: active.grant, revision: 1 },
      { ...snapshot(1, 100), stream: 'second' },
      100
    )
  ).toBe('applied')
})

it('rejects invalid routes and permanently closes on a session or source change', () => {
  for (const host of [
    'runtime:unresolved-owner',
    'ssh:a|b',
    'ssh:%',
    'ssh: ',
    'ssh:%20'
  ] as const) {
    const { active } = authority({ host })
    expect(createPortfolioAdapter(active.grant, () => active)).toBeNull()
  }
  const { active } = authority({ host: 'runtime:lab', kind: 'bot' })
  const adapter = createPortfolioAdapter(active.grant, () => active)!
  active.source = { ...active.source, mode: 'live' }
  expect(adapter.read(100, 10)).toBeNull()
  active.source = { ...active.source, mode: 'paper' }
  expect(adapter.read(100, 10)).toBeNull()
  active.session.worktreeId = 'other'
  expect(createPortfolioAdapter(active.grant, () => active)).toBeNull()
})

it('only accepts a current, original user review while the same grant is live', () => {
  const { active, controller } = authority({
    host: 'local',
    origin: 'conversation',
    accountId: null
  })
  const adapter = createPortfolioAdapter(active.grant, () => active)!
  const draft = {
    object: snapshot(1, 100).object,
    observedUs: 100,
    text: 'I hold two shares.',
    intent: 'current' as const,
    holdings: [lot],
    baseRevision: 0
  }
  const review = adapter.draft(draft, 100)!
  expect(adapter.read(100, 10)?.status).toBe('awaiting-confirmation')
  expect(adapter.decide({ ...review }, 'confirm')).toBe('denied')
  expect(adapter.decide(review, 'confirm')).toBe('applied')
  const pending = adapter.draft({ ...draft, baseRevision: 1 }, 100)!
  controller.abort()
  expect(adapter.decide(pending, 'confirm')).toBe('denied')
  expect(adapter.read(100, 10)).toBeNull()
})

function stream() {
  const { active } = authority()
  const { grant } = active
  const adapter = createPortfolioAdapter(grant, () => active)!
  function send<T extends { revision: number; observedUs: number }>(body: T, authoritative = true) {
    const { revision, observedUs } = body
    return adapter.ingest({ grant, revision, observedUs, authoritative }, body, 130)
  }
  expect(send(snapshot(1, 100))).toBe('applied')
  expect(send(snapshot(2, 105))).toBe('applied')
  return { adapter, send, read: () => adapter.read(130, 10) }
}

it('ignores a valid older replay but hides rows after a malformed older snapshot', () => {
  const { send, read } = stream()
  expect(send(snapshot(1, 100))).toBe('stale')
  expect(read()).toMatchObject({ status: 'ready', head: { revision: 2 } })
  const malformed = { ...snapshot(1, 100), holdings: [lot, lot] }
  expect(send(malformed)).toBe('invalid')
  expect(read()).toMatchObject({ status: 'needs-snapshot', positions: [] })
  expect(send(snapshot(3, 106))).toBe('applied')
})

it('preserves a newer trusted observation on a lower revision across reconnect', () => {
  const { adapter, send, read } = stream()
  adapter.disconnect()
  send(snapshot(1, 120))
  expect(send(snapshot(3, 110))).toBe('needs-snapshot')
  expect(read()?.positions).toEqual([])
  expect(send(snapshot(3, 120))).toBe('applied')
})

it('rejects a delta marked as a full snapshot even on a contiguous stream', () => {
  const { send, read } = stream()
  const delta = {
    kind: 'delta',
    baseRevision: 2,
    revision: 3,
    observedUs: 110,
    stream: 'first',
    object: snapshot(3, 110).object,
    accountId: 'paper1',
    mode: 'paper',
    upserts: [],
    removed: ['lot']
  }
  expect(send(delta, true)).toBe('needs-snapshot')
  expect(read()).toMatchObject({ status: 'needs-snapshot', head: { revision: 2 }, positions: [] })
  expect(send(snapshot(3, 110))).toBe('applied')
  expect(
    send({ ...delta, baseRevision: 3, revision: 4, object: snapshot(4, 110).object }, false)
  ).toBe('applied')
  expect(read()).toMatchObject({ status: 'ready', positions: [] })
})

it('binds approval to the latest delivery in the same active conversation and pane', () => {
  const { active } = authority({ origin: 'conversation', accountId: null })
  let paneTabId = 'portfolio'
  const host = createConversationPortfolio(
    active.grant,
    () => ({ ...active, paneTabId, sessionTabId: 'chat' }),
    () => 120
  )!
  const statement = {
    object: { sourceId: 'feed', objectId: 'one', revision: 'one', representation: 'text' },
    baseRevision: 0,
    observedUs: 100,
    intent: 'current',
    text: 'I hold two shares',
    holdings: [lot]
  } as const
  const delayed = host.begin()
  host.begin()(statement)
  const first = host.source.getSnapshot()!.proposal!
  host.begin()(statement)
  const second = host.source.getSnapshot()!.proposal!
  delayed({ ...statement, text: 'Late response' })
  first.decide('confirm')
  expect(host.source.getSnapshot()?.proposal).toBe(second)
  expect(host.source.getSnapshot()?.view.positions).toEqual([])
  second.decide('confirm')
  expect(
    host.source.getSnapshot()?.view.positions.map(({ holding }) => holding.quantity.value)
  ).toEqual(['2.00'])
  host.begin()({ ...statement, baseRevision: 1, object: { ...statement.object, revision: 'two' } })
  const correction = host.source.getSnapshot()!.proposal!
  paneTabId = 'replacement'
  correction.decide('confirm')
  paneTabId = 'portfolio'
  expect(host.source.getSnapshot()).toBeNull()
})
