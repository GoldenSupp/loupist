import { createHash } from 'node:crypto'
import { isMainThread } from 'node:worker_threads'
import { z } from 'zod'
import { id, time } from '../../../shared/rpc-contract/aie-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type Database from '../../sqlite/sync-database'
import { requireThat } from '../contract'
import type { SleepBudget } from './idea-watch'

export const quote = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    approved: z.literal(true),
    exclusiveLedgerId: id,
    budgetId: id,
    unit: id,
    utcDay: time,
    allocationRevision: time.positive(),
    dailyAllocation: time.positive(),
    maxCost: time.positive()
  })
)
export type Quote = z.infer<typeof quote>

const claim = lazyZodSchema(() =>
  z.strictObject({
    requestId: id,
    runId: id,
    binding: z.string().regex(/^[0-9a-f]{64}$/),
    quote,
    settlement: z.union([time.positive(), z.literal('neverStarted')]).optional()
  })
)
export type Claim = z.infer<typeof claim>

export function snapshot(claims: Claim[], q: Quote): SleepBudget | undefined {
  const runs: SleepBudget['runs'] = []
  let revision = 1
  for (const entry of claims) {
    const prior = entry.quote
    if (prior.budgetId !== q.budgetId) {
      continue
    }
    if (prior.unit !== q.unit || prior.utcDay > q.utcDay) {
      return
    }
    if (prior.utcDay === q.utcDay) {
      if (
        prior.allocationRevision !== q.allocationRevision ||
        prior.dailyAllocation !== q.dailyAllocation
      ) {
        return
      }
      if (entry.settlement !== 'neverStarted') {
        runs.push({ requestId: entry.requestId, units: entry.settlement ?? prior.maxCost })
      }
      revision += entry.settlement === undefined ? 1 : 2
    }
  }
  return {
    budgetId: q.budgetId,
    revision,
    utcDay: q.utcDay,
    dailyAllocation: q.dailyAllocation,
    maxCost: q.maxCost,
    runs
  }
}

export function permits({ runs, dailyAllocation, maxCost }: SleepBudget) {
  const used = runs.reduce((sum, run) => sum + BigInt(run.units), 0n)
  return runs.length < 4 && (used + BigInt(maxCost)) * 10n <= BigInt(dailyAllocation)
}

const schema = 'CREATE TABLE sleep_ledger(slot INTEGER PRIMARY KEY, payload TEXT NOT NULL) STRICT'
const application = 0x4c534c31

// The worker owns a dedicated hardened handle. Only an exclusively created file may be provisioned.
export function sleepLedger(db: Database, ledgerId: string, mode: 'create' | 'existing') {
  requireThat(!isMainThread && !db.isTransaction, 'worker_required')
  id.parse(ledgerId)
  requireThat(mode === 'create' || mode === 'existing', 'invalid_mode')
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF')

  function transaction<T>(action: () => T) {
    requireThat(!db.isTransaction, 'nested_transaction')
    requireThat(pragma('synchronous') === 2 && pragma('journal_mode') === 'delete', 'unsafe_ledger')
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      requireThat(!(result instanceof Promise), 'async_transaction')
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) {
        db.exec('ROLLBACK')
      }
      throw error
    }
  }

  function header(rows: string[]) {
    const hash = createHash('sha256')
    for (const row of rows) {
      hash.update(row).update('\n')
    }
    return JSON.stringify({ version: 1, ledgerId, count: rows.length, digest: hash.digest('hex') })
  }

  function pragma(name: string) {
    return db.pragma(name, { simple: true })
  }

  function objects() {
    return db.prepare('SELECT sql FROM main.sqlite_schema').all()
  }

  if (mode === 'create') {
    requireThat(pragma('page_count') === 0, 'occupied')
    requireThat(pragma('encoding') === 'UTF-8', 'unsupported_ledger')
    transaction(() => {
      requireThat(
        pragma('page_count') === 1 &&
          pragma('application_id') === 0 &&
          pragma('user_version') === 0 &&
          objects().length === 0,
        'occupied'
      )
      db.exec(schema)
      db.exec(`PRAGMA application_id=${application}; PRAGMA user_version=1`)
      db.prepare('INSERT INTO main.sleep_ledger VALUES(0,?)').run(header([]))
      read()
    })
  } else {
    transaction(read)
  }

  function read() {
    const definitions = objects()
    requireThat(
      pragma('application_id') === application &&
        pragma('user_version') === 1 &&
        definitions.length === 1 &&
        definitions[0].sql === schema &&
        pragma('quick_check') === 'ok',
      'unsupported_ledger'
    )
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    const rows = db
      .prepare('SELECT slot, CAST(payload AS BLOB) AS bytes FROM main.sleep_ledger ORDER BY slot')
      .all()
      .map(({ slot, bytes }, index) => {
        requireThat(slot === index && bytes instanceof Uint8Array, 'corrupt')
        return decoder.decode(bytes)
      })
    const [stored, ...payloads] = rows
    requireThat(stored === header(payloads), 'corrupt')
    const requests = new Set<string>()
    const runs = new Set<string>()
    const claims = payloads.map((raw) => {
      const entry = claim.parse(JSON.parse(raw))
      requireThat(
        JSON.stringify(entry) === raw &&
          entry.quote.exclusiveLedgerId === ledgerId &&
          !requests.has(entry.requestId) &&
          !runs.has(entry.runId),
        'corrupt'
      )
      requests.add(entry.requestId)
      runs.add(entry.runId)
      Object.freeze(entry.quote)
      return Object.freeze(entry)
    })
    return { claims, payloads }
  }

  return function locked<T>(action: (claims: Claim[], save: (entry: Claim) => void) => T) {
    return transaction(() => {
      const { claims, payloads } = read()
      let change: Claim | undefined
      Object.freeze(claims)
      const result = action(claims, (entry) => {
        requireThat(!change, 'multiple_changes')
        change = claim.parse(entry)
      })
      if (change) {
        const { settlement, ...original } = change
        const index = claims.findIndex((row) => row.requestId === original.requestId)
        const value = JSON.stringify(change)
        if (index === -1) {
          const account = snapshot(claims, original.quote)
          requireThat(
            settlement === undefined &&
              original.quote.exclusiveLedgerId === ledgerId &&
              !claims.some((row) => row.runId === original.runId) &&
              account &&
              permits(account),
            'denied'
          )
          payloads.push(value)
          db.prepare('INSERT INTO main.sleep_ledger VALUES(?,?)').run(payloads.length, value)
        } else {
          requireThat(
            settlement !== undefined && payloads[index] === JSON.stringify(original),
            'conflict'
          )
          payloads[index] = value
          db.prepare('UPDATE main.sleep_ledger SET payload=? WHERE slot=?').run(value, index + 1)
        }
        db.prepare('UPDATE main.sleep_ledger SET payload=? WHERE slot=0').run(header(payloads))
      }
      return result
    })
  }
}
