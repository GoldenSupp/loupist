import { z } from 'zod'
import Database from '../sqlite/sync-database'
import { id, resultSchema, time } from '../../shared/rpc-contract/aie-execution-params'
import { requireThat, resultValues } from './contract'

const text = z.string().min(1)
export const runReceipt = z.strictObject({
  version: z.literal(1),
  runId: id,
  requestId: id,
  digest: text,
  agent: id,
  chat: z.strictObject({
    sessionId: text,
    operationId: id,
    epoch: text,
    fence: time,
    fingerprint: text,
    commandFingerprint: text
  }),
  contract: z.strictObject({ deadline: time, schema: resultSchema }).optional(),
  binding: z
    .strictObject({ itemId: text, turnId: text, submissionId: text, fence: time })
    .optional(),
  status: z.enum([
    'unknown',
    'submitted',
    'queued',
    'running',
    'awaiting_confirmation',
    'cancel_requested',
    'cancelled',
    'failed',
    'unverified',
    'expired',
    'invalid_result',
    'completed'
  ]),
  revision: time.positive(),
  result: resultValues.optional(),
  claimed: z.literal(true).optional(),
  stop: z
    .strictObject({
      requestId: id,
      revision: time.positive(),
      operationId: id,
      refused: z.literal(true).optional()
    })
    .optional()
})
export type Run = z.infer<typeof runReceipt>

export class Receipts {
  private readonly db: Database

  constructor(path: string) {
    this.db = new Database(path)
    try {
      this.db.exec(`
        PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS runs(
          owner TEXT NOT NULL, request TEXT NOT NULL, run TEXT NOT NULL,
          stop TEXT, receipt TEXT NOT NULL,
          PRIMARY KEY(owner,request), UNIQUE(owner,run), UNIQUE(owner,stop)
        );
        CREATE TABLE IF NOT EXISTS rule_state(rule TEXT PRIMARY KEY, state TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS occurrences(
          request TEXT PRIMARY KEY NOT NULL, rule TEXT NOT NULL, seq INTEGER NOT NULL,
          reason TEXT NOT NULL, run TEXT
        );
        CREATE TABLE IF NOT EXISTS activations(
          run TEXT PRIMARY KEY, rule TEXT NOT NULL, target TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('unknown','running','settled'))
        );
        CREATE INDEX IF NOT EXISTS active_targets ON activations(target,state);
      `)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  close() {
    this.db.close()
  }

  transaction<T>(action: (db: Database) => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = action(this.db)
      requireThat(!(value instanceof Promise), 'async_transaction')
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      if (this.db.isTransaction) {
        this.db.exec('ROLLBACK')
      }
      throw error
    }
  }

  find(scope: string, query: { runId: string } | { requestId: string }): Run | undefined {
    const row =
      'runId' in query
        ? this.db
            .prepare('SELECT receipt FROM runs WHERE owner=? AND run=?')
            .get(scope, query.runId)
        : this.db
            .prepare('SELECT receipt FROM runs WHERE owner=? AND request=?')
            .get(scope, query.requestId)
    if (!row) {
      return
    }
    const run = runReceipt.parse(JSON.parse(String(row.receipt)))
    requireThat(
      'runId' in query ? run.runId === query.runId : run.requestId === query.requestId,
      'corrupt'
    )
    return run
  }

  insert(scope: string, run: Run) {
    this.db
      .prepare('INSERT INTO runs(owner,request,run,receipt) VALUES(?,?,?,?)')
      .run(scope, run.requestId, run.runId, JSON.stringify(runReceipt.parse(run)))
  }

  update(scope: string, run: Run) {
    run.revision++
    const changed = this.db
      .prepare('UPDATE runs SET receipt=?,stop=? WHERE owner=? AND request=? AND run=?')
      .run(
        JSON.stringify(runReceipt.parse(run)),
        run.stop?.requestId ?? null,
        scope,
        run.requestId,
        run.runId
      )
    requireThat(changed.changes === 1, 'missing')
  }
}
