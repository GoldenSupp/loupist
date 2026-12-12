import { expect, it } from 'vitest'
import {
  createPortfolio,
  type Holding,
  type HoldingStatement,
  type PortfolioFrame,
  type PortfolioScope
} from './portfolio'

const feed: PortfolioScope = {
  viewer: 'viewer',
  host: 'ssh:lab',
  kind: 'project',
  owner: '["folder","alpha"]',
  workspace: 'folder:alpha',
  instance: 'first',
  sessionId: 'chat',
  accountId: 'account',
  mode: 'paper',
  origin: 'tool',
  sourceId: 'source',
  routeId: 'read-only',
  grantId: 'grant',
  stream: 'positions'
}
const chat: PortfolioScope = { ...feed, accountId: null, origin: 'conversation' }

function holding(positionId: string) {
  return {
    positionId,
    assetId: 'aabbccddeeff00112233445566778899',
    name: 'Example',
    market: 'TEST',
    currency: null,
    unit: 'shares',
    quantity: { value: '9007199254740993.00010', scale: 5 },
    valuation: {
      unit: 'thousands',
      currency: 'EUR',
      amount: { value: '-0.0200', scale: 4 },
      observedUs: 90
    }
  } satisfies Holding
}

function observation(revision: number) {
  return {
    observedUs: 100 + revision,
    object: { sourceId: 'source', objectId: 'book', revision: `r${revision}`, representation: 'v1' }
  }
}

const statement: HoldingStatement = {
  ...observation(1),
  baseRevision: 0,
  text: 'I hold 9007199254740993.00010 shares of Example.',
  intent: 'current',
  holdings: [holding('lot')]
}

function snapshot(revision: number, holdings: Holding[] = [holding('lot')]) {
  return {
    ...observation(revision),
    kind: 'snapshot',
    complete: true,
    grantId: 'grant',
    accountId: 'account',
    mode: 'paper',
    stream: 'positions',
    revision,
    holdings
  } satisfies PortfolioFrame
}

function delta(revision: number, upserts: Holding[] = [], removed: string[] = []) {
  return {
    ...observation(revision),
    kind: 'delta',
    grantId: 'grant',
    accountId: 'account',
    mode: 'paper',
    stream: 'positions',
    revision,
    baseRevision: revision - 1,
    upserts,
    removed
  } satisfies PortfolioFrame
}

it('publishes only the latest exact review of an explicit current statement once', () => {
  const book = createPortfolio(chat, new AbortController().signal)
  const cancelled = book.draft(chat, statement, 110)!
  book.discard(chat, cancelled)
  expect(book.confirm(chat, cancelled)).toBe('denied')
  const edited = book.draft(chat, statement, 110)!
  for (const intent of ['change', 'hypothetical', 'unclear']) {
    const draft = book.draft(chat, { ...statement, intent }, 110)!
    expect(book.confirm(chat, draft)).toBe('invalid')
  }
  const input = holding('lot')
  const review = book.draft(chat, { ...statement, holdings: [input] }, 110)!
  input.quantity.value = '0'
  expect(book.confirm(chat, edited)).toBe('denied')
  expect(book.confirm(chat, structuredClone(review))).toBe('denied')
  expect(book.read(chat, 110, 25)).toMatchObject({ status: 'awaiting-confirmation', positions: [] })
  expect(book.confirm(chat, review)).toBe('applied')
  expect(book.confirm(chat, review)).toBe('denied')
  expect(book.draft(chat, statement, 110)).toBeNull()
  const replay = book.draft(chat, { ...statement, baseRevision: 1 }, 110)!
  expect(book.confirm(chat, replay)).toBe('conflict')
  expect(book.read(chat, 110, 25)?.positions[0].holding.quantity.value).toBe(
    '9007199254740993.00010'
  )
  expect(book.ingest(chat, snapshot(2), 110)).toBe('denied')
})

it('fences scope, source, account, mode and grant on both reads and writes', () => {
  const controller = new AbortController()
  const book = createPortfolio(feed, controller.signal)
  expect(book.ingest(feed, snapshot(1), 110)).toBe('applied')
  for (const change of [
    { viewer: 'second' },
    { host: 'local' },
    { kind: 'bot' },
    { owner: 'other' },
    { workspace: 'other' },
    { instance: undefined },
    { sessionId: 'other' },
    { accountId: 'other' },
    { mode: 'live' },
    { sourceId: 'other' },
    { stream: 'other' },
    { routeId: 'other' },
    { grantId: 'new' },
    { origin: 'conversation' }
  ] as const) {
    const other = { ...feed, ...change }
    expect(book.read(other, 110, 25)).toBeNull()
    expect(book.ingest(other, snapshot(2, []), 110)).toBe('denied')
  }
  for (const change of [
    { mode: 'live' },
    { accountId: 'other' },
    { stream: 'other' },
    { object: { ...observation(2).object, sourceId: 'other' } }
  ]) {
    expect(book.ingest(feed, { ...snapshot(2), ...change }, 110)).toBe('denied')
  }
  expect(book.read(feed, 110, 25)?.positions).toHaveLength(1)
  const manual = createPortfolio(chat, controller.signal)
  const review = manual.draft(chat, statement, 110)!
  controller.abort()
  expect(book.read(feed, 110, 25)).toBeNull()
  expect(book.ingest(feed, snapshot(2), 110)).toBe('denied')
  expect(manual.confirm(chat, review)).toBe('denied')
  const fresh = { ...feed, grantId: 'renewed' }
  const renewed = createPortfolio(fresh, new AbortController().signal)
  expect(renewed.ingest(fresh, snapshot(2), 110)).toBe('denied')
  expect(renewed.read(fresh, 110, 25)?.head).toBeNull()
})

it('preserves exact observations and units per position as independent values age', () => {
  const book = createPortfolio(feed, new AbortController().signal, ['EUR'])
  const first = holding('one')
  const other = holding('two')
  const initial = snapshot(1, [first, other])
  expect(book.ingest(feed, initial, 110)).toBe('applied')
  first.valuation.amount.value = '0'
  const unknown = { ...other, valuation: { ...other.valuation, currency: null } }
  expect(book.ingest(feed, delta(2, [unknown]), 110)).toBe('applied')
  const view = book.read(feed, 110, 20)!
  expect(view.positions[0]).toMatchObject({
    observation: { revision: 1, observedUs: 101, object: { revision: 'r1' } },
    holding: {
      unit: 'shares',
      quantity: { value: '9007199254740993.00010', scale: 5 },
      valuation: { amount: { value: '-0.0200', scale: 4 }, unit: 'thousands', currency: 'EUR' }
    },
    valuationStatus: 'current'
  })
  expect(view.positions[1]).toMatchObject({
    observation: { revision: 2 },
    valuationStatus: 'unknown-currency'
  })
  expect(book.read(feed, 111, 20)?.positions[0].valuationStatus).toBe('stale')
  expect(book.ingest(feed, delta(3, [], ['one']), 111)).toBe('applied')
  expect(book.read(feed, 111, 20)?.positions.map((p) => p.holding.positionId)).toEqual(['two'])
  const unsupported = { ...other, valuation: { ...other.valuation, currency: 'ZZZ' } }
  expect(book.ingest(feed, delta(4, [unsupported]), 111)).toBe('applied')
  expect(book.read(feed, 111, 25)?.positions[0]).toMatchObject({
    holding: { valuation: { currency: 'ZZZ' } },
    valuationStatus: 'unknown-currency'
  })
})

it('rejects malformed frames atomically, including precision loss and ambiguous removals', () => {
  const book = createPortfolio(feed, new AbortController().signal)
  book.ingest(feed, snapshot(1), 110)
  const row = holding('other')
  for (const frame of [
    { ...snapshot(2, []), complete: false },
    { ...snapshot(2), observedUs: 111 },
    { ...snapshot(2), revision: Number.MAX_SAFE_INTEGER + 1 },
    snapshot(2, [row, row]),
    delta(2, [{ ...row, unrealizedPnl: { ...row.valuation, observedUs: 103 } }], ['lot']),
    delta(2, [row], ['other']),
    delta(2, [row], ['lot', 'lot']),
    delta(2, [{ ...row, valuation: { ...row.valuation, observedUs: 103 } }], ['lot']),
    ...[1.5, '1e3', '2.0', '7'.repeat(129)].map((value) => ({
      ...delta(2, [], ['lot']),
      upserts: [{ ...row, quantity: { value, scale: 0 } }]
    }))
  ]) {
    expect(book.ingest(feed, frame, 110)).toBe('invalid')
  }
  expect(book.read(feed, 110, 25)?.positions.map((p) => p.holding.positionId)).toEqual(['lot'])
  expect(book.ingest(feed, delta(2, [row], ['lot']), 110)).toBe('applied')
})

it('requires a covering snapshot after a missing delta or disconnect, even across retries', () => {
  const book = createPortfolio(feed, new AbortController().signal)
  expect(book.ingest(feed, delta(2), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, snapshot(2), 110)).toBe('applied')
  expect(book.ingest(feed, delta(5), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, delta(3), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, snapshot(4), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, { ...snapshot(5), observedUs: 103 }, 110)).toBe('needs-snapshot')
  expect(book.read(feed, 110, 25)).toMatchObject({ status: 'needs-snapshot', positions: [] })
  expect(book.ingest(feed, snapshot(5, []), 110)).toBe('applied')
  expect(book.read(feed, 110, 25)).toMatchObject({ status: 'ready', positions: [] })
  book.disconnect(feed)
  expect(book.ingest(feed, snapshot(5, []), 110)).toBe('duplicate')
  expect(book.ingest(feed, delta(6), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, snapshot(6), 110)).toBe('applied')
})

it('never rolls back the head or silently accepts contradictory retries', () => {
  const book = createPortfolio(feed, new AbortController().signal)
  book.ingest(feed, snapshot(1), 110)
  expect(book.ingest(feed, delta(2), 110)).toBe('applied')
  expect(book.ingest(feed, delta(2), 110)).toBe('duplicate')
  expect(book.ingest(feed, snapshot(1, []), 110)).toBe('stale')
  expect(book.ingest(feed, { ...snapshot(3), observedUs: 101 }, 110)).toBe('stale')
  expect(book.read(feed, 110, 25)?.status).toBe('needs-snapshot')
  expect(book.ingest(feed, delta(2, [], ['lot']), 110)).toBe('conflict')
  expect(book.read(feed, 110, 25)).toMatchObject({
    status: 'needs-snapshot',
    head: { revision: 2 }
  })
  expect(book.ingest(feed, snapshot(3), 110)).toBe('applied')
  expect(book.ingest(feed, { ...delta(8), object: observation(1).object }, 110)).toBe('conflict')
  expect(book.ingest(feed, snapshot(4), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, snapshot(8), 110)).toBe('applied')
})

it('requires resynchronization when an apparently contiguous delta omits its real base', () => {
  const book = createPortfolio(feed, new AbortController().signal)
  expect(book.ingest(feed, snapshot(5), 110)).toBe('applied')
  expect(book.ingest(feed, { ...delta(6), baseRevision: 4 }, 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, delta(6), 110)).toBe('needs-snapshot')
  expect(book.ingest(feed, snapshot(6), 110)).toBe('applied')
  expect(book.ingest(feed, delta(7, [holding('new')], ['missing']), 110)).toBe('needs-snapshot')
  expect(book.read(feed, 110, 25)).toMatchObject({ head: { revision: 6 }, positions: [] })
})

it('keeps reported P&L separate from valuation and cash across row replacements', () => {
  const book = createPortfolio(feed, new AbortController().signal, ['USD', 'EUR'])
  const pnl = {
    amount: { value: '-9007199254740993.00010', scale: 5 },
    currency: 'USD',
    unit: 'dollars',
    observedUs: 95
  }
  const lot = { ...holding('lot'), name: 'CASH', unrealizedPnl: pnl }
  const cash = {
    ...holding('balance'),
    name: 'CASH',
    isCash: true,
    assetId: null,
    valuation: null,
    currency: 'EUR',
    quantity: { value: '123.00', scale: 2 },
    unit: 'euros'
  }
  expect(book.ingest(feed, snapshot(1, [lot, cash]), 110)).toBe('applied')
  pnl.amount.value = '0'
  const [first, balance] = book.read(feed, 110, 15)!.positions
  expect(first.holding.isCash).toBeUndefined()
  expect(first).toMatchObject({
    holding: {
      unrealizedPnl: {
        amount: { value: '-9007199254740993.00010', scale: 5 },
        currency: 'USD',
        unit: 'dollars',
        observedUs: 95
      }
    },
    valuationStatus: 'stale',
    unrealizedPnlStatus: 'current'
  })
  expect(book.read(feed, 111, 15)?.positions[0].unrealizedPnlStatus).toBe('stale')
  expect(balance).toMatchObject({ holding: cash, unrealizedPnlStatus: 'missing' })
  const zero = { ...pnl, amount: { value: '0.00', scale: 2 }, currency: 'ZZZ' }
  expect(book.ingest(feed, delta(2, [{ ...lot, unrealizedPnl: zero }]), 111)).toBe('applied')
  const updated = book.read(feed, 111, 15)!.positions
  expect(updated[0]).toMatchObject({
    holding: { unrealizedPnl: zero },
    unrealizedPnlStatus: 'unknown-currency'
  })
  expect(updated[1]).toEqual(balance)
  book.disconnect(feed)
  expect(book.read(feed, 111, 15)?.positions).toEqual([])
  expect(book.ingest(feed, snapshot(3, [holding('lot')]), 111)).toBe('applied')
  expect(book.read(feed, 111, 15)?.positions.map((p) => p.unrealizedPnlStatus)).toEqual(['missing'])
})

it('requires the exact review to publish a cash correction and clears omitted fields', () => {
  const book = createPortfolio(chat, new AbortController().signal, ['EUR'])
  const corrected = {
    ...holding('lot'),
    currency: 'EUR',
    unit: 'euros',
    quantity: { value: '123.00', scale: 2 },
    assetId: null,
    valuation: null
  }
  const row = {
    ...corrected,
    isCash: true,
    unrealizedPnl: { ...holding('lot').valuation, unit: 'euros' }
  }
  const review = book.draft(
    chat,
    {
      ...statement,
      text: 'I hold 123.00 euros in cash with reported unrealized P&L of -0.0200 euros.',
      holdings: [row]
    },
    110
  )!
  expect(book.confirm(chat, structuredClone(review))).toBe('denied')
  expect(book.read(chat, 110, 25)?.positions).toEqual([])
  expect(book.confirm(chat, review)).toBe('applied')
  const correction = book.draft(
    chat,
    {
      ...statement,
      ...observation(2),
      baseRevision: 1,
      text: 'Correction: this is a 123.00 euro position with no cash designation or P&L reported.',
      holdings: [corrected]
    },
    110
  )!
  expect(book.read(chat, 110, 25)?.positions[0]).toMatchObject({
    holding: row,
    unrealizedPnlStatus: 'current'
  })
  expect(book.confirm(chat, correction)).toBe('applied')
  const positions = book.read(chat, 110, 25)!.positions
  expect(positions.map((p) => p.holding)).toEqual([corrected])
  expect(positions[0].unrealizedPnlStatus).toBe('missing')
})
