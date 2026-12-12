import { z } from 'zod'
import Database from '../sqlite/sync-database'
import { id, resultSchema, time } from '../../shared/rpc-contract/aie-execution-params'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { key, requireThat, resultValues } from './contract'
import { pending, type ReceiptRequest, type Decision } from './receipt-operations'

const text = lazyZodSchema(() => z.string().min(1))
export const runReceipt = lazyZodSchema(() =>
  z.strictObject({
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
)
export type Run = z.infer<typeof runReceipt>

export class Receipts {
  private readonly db: Database

  constructor(path: string) {
    this.db = new Database(path)
    try {
      this.db.exec(`
        PRAGMA busy_timeout=5000;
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
    requireThat(!this.db.isTransaction, 'nested_transaction')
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

// One synchronous transaction per owner turn. Conversation work and consent never hold the lock.
export function applyReceiptRequest(store: Receipts, input: ReceiptRequest): Decision {
  const { scope, sessionId, epoch, agent, fence, op } = input
  function verify(run: Run) {
    requireThat(
      run.chat.sessionId === sessionId &&
        run.agent === agent &&
        run.chat.epoch === epoch &&
        fence >= run.chat.fence,
      'stale'
    )
  }
  return store.transaction(() => {
    if (op.kind === 'reserve') {
      const { run } = op
      const old = store.find(scope, { requestId: run.requestId })
      if (old) {
        verify(old)
        requireThat(old.digest === run.digest, 'conflict')
        return { run: old }
      }
      verify(run)
      requireThat(!run.contract || run.contract.deadline > Date.now(), 'expired')
      store.insert(scope, run)
      return { run, reserved: true }
    }

    const run = store.find(scope, op.kind === 'read' ? op.query : op)
    requireThat(run, 'denied')
    verify(run)
    switch (op.kind) {
      case 'read':
        return { run }
      case 'submitted':
        if (run.revision === 1 && op.status !== 'unknown') {
          run.status = op.status
          store.update(scope, run)
        }
        return { run }
      case 'stop': {
        const { evidence, stop } = op
        requireThat(
          !run.stop &&
            run.revision === stop.revision &&
            run.status === 'running' &&
            (!run.contract || Date.now() < run.contract.deadline) &&
            evidence.status === 'running' &&
            evidence.binding &&
            key('turn', run.binding) === key('turn', evidence.binding) &&
            evidence.binding.fence === fence,
          'not_cancellable'
        )
        run.stop = stop
        run.status = 'cancel_requested'
        store.update(scope, run)
        return { run }
      }
      case 'interrupted':
        requireThat(run.stop?.operationId === op.operationId, 'unverified')
        if (op.refused && run.status === 'cancel_requested') {
          run.stop.refused = true
          store.update(scope, run)
        }
        return { run }
      case 'observe':
        return observe(store, scope, run, op, fence)
    }
  })
}

function observe(
  store: Receipts,
  scope: string,
  run: Run,
  op: Extract<ReceiptRequest['op'], { kind: 'observe' }>,
  fence: number
): Decision {
  const { request, evidence } = op
  const wantsResult = request.action === 'results' || request.action === 'claim'
  const original = { status: run.status, binding: run.binding, revision: op.revision }

  const fresh = run.revision === original.revision
  if (fresh && pending(run)) {
    if (run.stop) {
      if (evidence?.status === 'cancelled') {
        run.status = 'cancelled'
      }
    } else if (run.contract && Date.now() >= run.contract.deadline) {
      run.status = 'expired'
    } else if (evidence) {
      if (evidence.binding) {
        requireThat(evidence.binding.fence <= fence, 'stale')
      }
      Object.assign(run, evidence)
    }
    if (run.status !== original.status || (!original.binding && run.binding)) {
      store.update(scope, run)
    }
  }
  if (request.action === 'cancel') {
    requireThat(
      run.stop?.requestId === request.requestId && run.stop.revision === request.revision,
      'conflict'
    )
  }
  if (wantsResult && run.result) {
    requireThat(
      fresh && evidence?.result && key('result', run.result) === key('result', evidence.result),
      'unverified'
    )
    if (request.action === 'claim') {
      requireThat(request.requestId === run.requestId, 'mismatch')
      if (run.claimed) {
        return { run }
      }
      run.claimed = true
      store.update(scope, run)
    }
    return { run, result: run.result }
  }
  return { run }
}
