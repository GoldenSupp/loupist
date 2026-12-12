import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as WorkerThreads from 'node:worker_threads'
import { afterEach, expect, test, vi } from 'vitest'
import Database from '../../sqlite/sync-database'
import { fixture } from './fixture.test-support'
import type { LocalWatchSource } from './local-watch'
import { WorkerReceipts } from './worker-receipts'
import { sleepLedger, type Quote } from './sleep-ledger'

// Vitest also runs SQLite tests in isolated child processes.
vi.mock('node:worker_threads', async (load) => ({
  ...(await load<typeof WorkerThreads>()),
  isMainThread: false
}))

const cleanup: (() => void)[] = []
afterEach(() => {
  while (cleanup.length) {
    cleanup.pop()!()
  }
})

function files() {
  const root = mkdtempSync(join(tmpdir(), 'sleep-'))
  cleanup.push(() => rmSync(root, { recursive: true }))
  const path = join(root, 'ledger.db')
  function open(mode: 'create' | 'existing', ledgerId = 'local') {
    const db = new Database(path)
    const store = new WorkerReceipts(join(root, 'receipts.db'))
    function close() {
      db.close()
      store.close()
      const index = cleanup.indexOf(close)
      if (index !== -1) {
        cleanup.splice(index, 1)
      }
    }
    cleanup.push(close)
    return { db, store, close, api: store.bindLocalWatch(db, ledgerId, mode) }
  }
  return { open, path }
}

function watch(sessionId: string, maxCost = 6) {
  const { grant, input, host, controller } = fixture()
  input.head.scope.sessionId = sessionId
  const q: Quote = {
    version: 1,
    approved: true,
    exclusiveLedgerId: 'local',
    allocationRevision: 1,
    budgetId: 'daily',
    unit: 'credits',
    dailyAllocation: 100,
    utcDay: 0,
    maxCost
  }
  const source: LocalWatchSource = {
    ...host,
    now: () => q.utcDay * 86_400_000 + 100,
    delivery: (head) => ({
      delivery: 'live',
      observedAt: source.now(),
      occurrenceId: `event-${head.seq}`
    }),
    quote: () => q,
    ownsUnreserved: () => true,
    outcome: () => undefined
  }
  function bill(units: number) {
    source.outcome = (_, __, ref) => ({
      ...ref,
      version: 1,
      budgetId: 'daily',
      result: { kind: 'billed', utcDay: 0, unit: 'credits', units }
    })
  }
  return { args: [grant, input.head, source] as const, controller, input, q, source, bill }
}

test('writers share holds and immutable settlements across reviewed scopes', async () => {
  const { open } = files()
  const a = open('create').api
  const b = open('existing').api
  const first = watch('a')
  const second = watch('b')
  second.input.head.scope.ownerKind = 'standaloneBot'
  const results = await Promise.all([a.review(...first.args), b.review(...second.args)])
  expect(results.map(Boolean)).toEqual([true, false])
  const [ref] = b.pending(...first.args)
  expect(ref.runId).toBe(results[0]?.activation.runId)
  second.bill(1)
  expect(b.recover(...second.args, ref)).toBe(false)
  for (const invalid of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    first.bill(invalid)
    expect(a.recover(...first.args, ref)).toBe(false)
  }
  first.bill(4)
  expect(b.recover(...first.args, ref)).toBe(true)
  expect(a.recover(...first.args, ref)).toBe(true)
  first.bill(1)
  expect(a.recover(...first.args, ref)).toBe(false)
  expect(await b.review(...second.args)).toBeUndefined()
  expect(await b.review(...watch('c', 7).args)).toBeUndefined()
  expect(await b.review(...watch('d', 6).args)).toBeDefined()
  expect(await a.review(...watch('e', 1).args)).toBeUndefined()
})

test('starts stay spent after settlement, midnight starts a separate UTC allocation', async () => {
  const { open } = files()
  const a = open('create').api
  for (let i = 0; i < 4; i++) {
    const run = watch(`run${i}`, 1)
    expect(await a.review(...run.args)).toBeDefined()
    run.bill(1)
    expect(a.recover(...run.args, a.pending(...run.args)[0])).toBe(true)
  }
  expect(await a.review(...watch('fifth', 1).args)).toBeUndefined()
  const next = watch('tomorrow', 10)
  next.q.utcDay = 1
  next.source.now = () => 86_400_000
  expect(await a.review(...next.args)).toBeDefined()
  expect(await a.review(...watch('rollback', 1).args)).toBeUndefined()
})

test('interruption retains the hold until authorized recovery', async () => {
  const { open } = files()
  const first = open('create')
  const run = watch('a')
  const result = first.api.review(...run.args)
  run.controller.abort()
  expect(await result).toBeUndefined()
  expect(first.api.pending(...run.args)).toEqual([])
  first.close()

  const { api, store } = open('existing')
  const restored = watch('a')
  const [ref] = api.pending(...restored.args)
  const state = () =>
    store.transaction((db) =>
      db.prepare('SELECT state FROM activations WHERE run=?').get(ref.runId)
    )
  expect(state()?.state).toBe('unknown')
  expect(await api.review(...restored.args)).toBeUndefined()
  expect(api.recover(...restored.args, ref)).toBe(false)
  expect(api.recover(...restored.args, { ...ref, requestId: 'other' })).toBe(false)
  expect(state()?.state).toBe('unknown')
  restored.bill(2)
  restored.q.utcDay = 1
  expect(api.recover(...restored.args, ref)).toBe(true)
  expect(state()?.state).toBe('settled')
  expect(api.pending(...restored.args)).toEqual([])
  expect(await api.review(...restored.args)).toBeUndefined()
  restored.input.head.seq++
  restored.source.delivery = () => ({
    delivery: 'replay',
    observedAt: restored.source.now(),
    occurrenceId: 'replay'
  })
  expect(await api.review(...restored.args)).toBeUndefined()
})

test('pre-hold recovery survives a lost reply without repeating the review', async () => {
  const { open, path } = files()
  const first = open('create')
  const run = watch('a')
  let calls = 0
  run.source.quote = () => {
    if (++calls === 3) {
      throw new Error('interrupted')
    }
    return run.q
  }
  await expect(first.api.review(...run.args)).rejects.toThrow('interrupted')
  first.close()
  const { api, close } = open('existing')
  run.source.ownsUnreserved = () => false
  expect(api.pending(...run.args)).toEqual([])
  run.source.ownsUnreserved = () => true
  const [ref] = api.pending(...run.args)
  expect(await api.review(...run.args)).toBeUndefined()
  run.bill(1)
  expect(api.recover(...run.args, ref)).toBe(false)
  const before = readFileSync(path)
  run.source.outcome = (_, __, reference) => ({
    ...reference,
    version: 1,
    budgetId: 'daily',
    result: { kind: 'neverStarted' }
  })
  expect(api.recover(...run.args, ref)).toBe(true)
  close()

  const retry = open('existing').api
  expect(retry.recover(...run.args, ref)).toBe(true)
  expect(retry.recover(...run.args, { ...ref, requestId: 'missing' })).toBe(false)
  expect(retry.recover(...run.args, { ...ref, runId: 'missing' })).toBe(false)
  run.source.ownsUnreserved = () => false
  expect(retry.recover(...run.args, ref)).toBe(false)
  run.source.ownsUnreserved = () => true
  run.source.outcome = () => undefined
  expect(retry.recover(...run.args, ref)).toBe(false)
  run.bill(1)
  expect(retry.recover(...run.args, ref)).toBe(false)
  expect(retry.pending(...run.args)).toEqual([])
  expect(await retry.review(...run.args)).toBeUndefined()
  expect(readFileSync(path).equals(before)).toBe(true)
})

test('only a fenced non-start releases a hold and preserves the occurrence', async () => {
  const { open } = files()
  const { api } = open('create')
  const run = watch('held', 10)
  expect(await api.review(...run.args)).toBeDefined()
  const [ref] = api.pending(...run.args)
  const wrongEpoch = watch('held')
  wrongEpoch.input.head.scope.epoch = 'replaced'
  expect(api.pending(...wrongEpoch.args)).toEqual([])
  expect(await api.review(...watch('blocked', 1).args)).toBeUndefined()
  run.source.outcome = () => ({
    ...ref,
    version: 1,
    budgetId: 'daily',
    result: { kind: 'neverStarted' }
  })
  expect(api.recover(...run.args, ref)).toBe(true)
  run.bill(1)
  expect(api.recover(...run.args, ref)).toBe(false)
  expect(await api.review(...run.args)).toBeUndefined()
  expect(await api.review(...watch('fresh', 10).args)).toBeDefined()
})

test('bad or changed approvals cannot create holds', async () => {
  const { open, path } = files()
  const { api } = open('create')
  const before = readFileSync(path)
  const run = watch('a')
  for (const change of [
    { version: 2 },
    { approved: false },
    { exclusiveLedgerId: 'other' },
    { maxCost: 0 },
    { dailyAllocation: -1 },
    { unit: '' },
    { budgetId: 'other' }
  ]) {
    run.source.quote = () => Object.assign({ ...run.q }, change)
    expect(await api.review(...run.args)).toBeUndefined()
  }
  let calls = 0
  run.source.quote = () => ({ ...run.q, allocationRevision: ++calls === 3 ? 2 : 1 })
  expect(await api.review(...run.args)).toBeUndefined()
  expect(readFileSync(path).equals(before)).toBe(true)
})

test.each(['UTF-16le', 'UTF-16be'])('rejects %s before provisioning a ledger', (encoding) => {
  const { path } = files()
  const db = new Database(path)
  try {
    db.exec(`PRAGMA encoding='${encoding}'`)
    const before = readFileSync(path)
    expect(() => sleepLedger(db, 'local', 'create')).toThrow()
    expect(db.isTransaction).toBe(false)
    expect(db.pragma('application_id', { simple: true })).toBe(0)
    expect(db.pragma('user_version', { simple: true })).toBe(0)
    expect(db.prepare('SELECT sql FROM sqlite_schema').all()).toEqual([])
    expect(readFileSync(path).equals(before)).toBe(true)
  } finally {
    db.close()
  }
})

test('future, foreign and damaged ledgers stay byte-identical', async () => {
  const { open, path } = files()
  const { api, db } = open('create')
  expect(await api.review(...watch('a').args)).toBeDefined()
  expect(() => open('existing', 'other')).toThrow()
  expect(() => open('create')).toThrow()
  for (const sql of [
    'PRAGMA user_version=2',
    'PRAGMA user_version=1; PRAGMA application_id=0',
    'PRAGMA application_id=0x4c534c31; DELETE FROM sleep_ledger WHERE slot=1'
  ]) {
    db.exec(sql)
    const before = readFileSync(path)
    expect(() => open('existing')).toThrow()
    await expect(api.review(...watch('b').args)).rejects.toThrow()
    expect(readFileSync(path).equals(before)).toBe(true)
  }
})
