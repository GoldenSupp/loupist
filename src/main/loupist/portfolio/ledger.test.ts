import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, afterEach, expect, it } from 'vitest'
import { PortfolioParams, portfolioFrame } from '../../../shared/rpc-contract/loupist-params'
import Database from '../../sqlite/sync-database'
import { connect } from '../storage/database'

let directory: string
let profile: Awaited<ReturnType<typeof connect>>
beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'loupist-books-')))
  profile = await connect(directory, 'journal')
})
afterEach(async () => {
  profile.close()
  await rm(directory, { recursive: true, force: true })
})

async function reopen() {
  profile.close()
  profile = await connect(directory)
}

function run(action: string, fields: object = {}) {
  const request = PortfolioParams.parse({
    selector: 'id:fixture',
    requestId: randomUUID(),
    action,
    ...fields
  })
  return profile.run({ op: 'books', id: 0, scope: 'test', policy: {}, request }).books?.result
}

const row = (positionId: string) => ({
  positionId,
  name: 'Example',
  unit: 'shares',
  quantity: { value: '1', scale: 0 }
})
const first = {
  schema: 'portfolio.v1',
  book: 'demo',
  stream: 'prices',
  seq: 1,
  observedUs: 42,
  baseRevision: 0,
  kind: 'snapshot',
  complete: true
}

it('preserves paper metadata and exact, separately denominated measurements across delete and repeated undo', async () => {
  await reopen()
  const book = 'demo'
  const money = (value: string, currency: string) => ({
    amount: { value, scale: value.split('.')[1]?.length ?? 0 },
    currency,
    unit: currency,
    observedUs: 40
  })
  run('create', { book, name: 'Original', mode: 'paper' })
  run('rename', { book, name: 'Renamed' })
  const holdings = [
    {
      ...row('a'),
      valuation: money('9007199254740993.5', 'USDT'),
      unrealizedPnl: money('-0.04', 'USDT')
    },
    { ...row('b'), valuation: money('0.05', 'USDT') },
    { ...row('c'), valuation: money('1', 'USDC') }
  ]
  run('ingest', { frame: { ...first, baseRevision: 2, holdings } })
  run('delete', { book, expectedRevision: 3 })
  await reopen()
  expect(run('list', { book })).toMatchObject({
    books: [],
    deletedBooks: [{ name: 'Renamed', revision: 4 }]
  })
  run('undo', { book })
  expect(run('summary', { book })).toMatchObject({
    summary: [
      {
        mode: 'paper',
        name: 'Renamed',
        positionCount: 3,
        valuation: [
          { currency: 'USDT', count: 2, amount: { value: '9007199254740993.55' } },
          { currency: 'USDC', amount: { value: '1' } }
        ],
        unrealizedPnl: [{ currency: 'USDT', count: 1, amount: { value: '-0.04' } }]
      }
    ]
  })
  run('undo', { book })
  run('undo', { book })
  expect(run('list', { book })).toMatchObject({
    books: [{ name: 'Original', revision: 7, positions: [] }]
  })
  run('undo', { book })
  expect(run('list')).toMatchObject({ books: [], deletedBooks: [{ revision: 8, undoRevision: 0 }] })
  expect(() => run('undo', { book })).toThrow('no_history')
  expect(run('create', { book, mode: 'live' })).toMatchObject({ mode: 'live', revision: 9 })
})

it('keeps deletion reversible when restoring a book would exceed the active limit', () => {
  const book = 'original'
  run('create', { book, mode: 'live' })
  run('delete', { book })
  for (let i = 0; i < 32; i++) {
    run('create', { book: `new-${i}`, mode: 'live' })
  }
  expect(() => run('undo', { book })).toThrow('book_limit')
  run('delete', { book: 'new-0' })
  expect(run('undo', { book, expectedRevision: 2 })).toMatchObject({ revision: 3 })
})

it('migrates colliding project books once without merging positions, stream receipts or undo history', async () => {
  const db = new Database(join(directory, 'loupist.sqlite'))
  try {
    for (const project of ['a', 'b']) {
      const head = {
        book: 'demo',
        revision: 1,
        observedUs: 42,
        seq: 1,
        stream: 'prices',
        stale: false
      }
      db.prepare('INSERT INTO books VALUES(?,?,?)').run(project, 'demo', JSON.stringify(head))
      db.prepare('INSERT INTO positions VALUES(?,?,?,?,?)').run(
        project,
        'demo',
        project,
        0,
        JSON.stringify(row(project))
      )
      const before = { ...head, revision: 0, positions: [], observedUs: 0, seq: 0, stream: '' }
      db.prepare('INSERT INTO commits VALUES(?,?,?,?,?)').run(
        project,
        'demo',
        1,
        JSON.stringify(before),
        project
      )
      const frame = portfolioFrame.parse({ ...first, holdings: [row(project)] })
      const hash = createHash('sha256').update(JSON.stringify(frame)).digest('hex')
      const receipt = {
        objectRef: 'demo',
        cursor: 1,
        revision: 1,
        status: 'committed',
        requestId: project
      }
      db.prepare('INSERT INTO streams VALUES(?,?,?,?,?,?)').run(
        project,
        'demo',
        'prices',
        1,
        hash,
        JSON.stringify(receipt)
      )
    }
  } finally {
    db.close()
  }
  await reopen()
  expect(run('list')).toMatchObject({
    books: [
      { book: 'demo', positions: [row('a')] },
      { book: 'demo-2', positions: [row('b')] }
    ]
  })
  await reopen()
  expect(
    run('stream', { frame: { ...first, book: 'demo-2', holdings: [row('b')] } })
  ).toMatchObject({ requestId: 'b', objectRef: 'demo-2', revision: 1 })
  run('undo', { book: 'demo-2' })
  expect(run('list')).toMatchObject({
    books: [
      { book: 'demo', positions: [row('a')] },
      { book: 'demo-2', revision: 2, positions: [] }
    ]
  })
})
