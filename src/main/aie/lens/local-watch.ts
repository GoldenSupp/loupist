import { z } from 'zod'
import { id, time } from '../../../shared/rpc-contract/aie-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type Database from '../../sqlite/sync-database'
import { key, owner, requireThat } from '../contract'
import type { Receipts } from '../receipts'
import { reconcileActivation, rule } from '../triggers'
import { ideaWatch, type WatchHost } from './idea-watch'
import { current, evaluateLens, type LensGrant, type LensHead } from './lens'
import { permits, quote, sleepLedger, snapshot, type Quote } from './sleep-ledger'

const reviewed = lazyZodSchema(() =>
  z.strictObject({
    computation: id,
    when: z.enum(['supported', 'contradicted']),
    automation: rule,
    budgetId: id
  })
)
type Watch = z.infer<typeof reviewed>
const reference = lazyZodSchema(() => z.strictObject({ requestId: id, runId: id }))
type Reference = z.infer<typeof reference>
const outcome = lazyZodSchema(() =>
  reference.extend({
    version: z.literal(1),
    budgetId: id,
    result: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('neverStarted') }),
      z.strictObject({ kind: z.literal('billed'), utcDay: time, unit: id, units: time.positive() })
    ])
  })
)

// All callbacks read current, immutable host state synchronously. No RPC or provider calls under lock.
export type LocalWatchSource = Pick<WatchHost, 'now' | 'resolve' | 'delivery'> & {
  quote(head: LensHead, watch: Watch): Quote | undefined
  ownsUnreserved?(head: LensHead, watch: Watch, ref: Reference): boolean
  outcome(head: LensHead, watch: Watch, ref: Reference): z.infer<typeof outcome> | undefined
}

function context(grant: LensGrant, head: LensHead, source: LocalWatchSource) {
  if (!current(grant, head)) {
    return
  }
  const parsed = reviewed.safeParse(source.resolve(head))
  if (!parsed.success) {
    return
  }
  const watch = parsed.data
  const { automation } = watch
  const [target] = automation.targets
  if (automation.targets.length !== 1 || target.kind !== 'notify') {
    return
  }
  const { scope, definitionRevision, fingerprint } = head
  const { ownerKind, storeWorkspaceId, sessionId, principal } = scope
  // Match ideaWatch and triggers exactly, including the original occurrence rather than overlap rows.
  const ruleId = key(
    'lens.watch',
    { ownerKind, storeWorkspaceId, sessionId },
    definitionRevision,
    fingerprint,
    watch
  )
  const resolved = { ...automation, ruleId }
  const { revision, signal, version, generation } = resolved
  const rk = key(
    'rule',
    owner(principal),
    ruleId,
    revision,
    automation.source,
    signal,
    version,
    generation
  )
  const tk = key('target', owner(principal), target)
  const binding = key('lens.sleep', scope, rk, tk)
  function active() {
    if (grant.signal.aborted) {
      return false
    }
    const latest = reviewed.safeParse(source.resolve(head))
    return (
      latest.success && key('watch', latest.data) === key('watch', watch) && current(grant, head)
    )
  }
  return { watch, resolved, target, principal, rk, tk, binding, active }
}
type Context = NonNullable<ReturnType<typeof context>>

function receipts(store: Receipts, ctx: Context, state: 'unknown' | 'settled', run?: string) {
  return store.transaction((db) => {
    requireThat(ctx.active(), 'denied')
    return db
      .prepare(
        `SELECT o.request AS requestId, a.run AS runId, o.seq
         FROM activations a JOIN occurrences o ON o.run=a.run AND o.rule=a.rule
         WHERE a.rule=? AND a.target=? AND a.state=? AND o.reason='reserved'
           AND (? IS NULL OR a.run=?)`
      )
      .all(ctx.rk, ctx.tk, state, run ?? null, run ?? null)
      .map((row) => reference.extend({ seq: time.positive() }).parse(row))
  })
}

export function localWatch(
  store: Receipts,
  db: Database,
  ledgerId: string,
  mode: 'create' | 'existing'
) {
  const locked = sleepLedger(db, ledgerId, mode)

  async function review(grant: LensGrant, expected: LensHead, source: LocalWatchSource) {
    const head = structuredClone(expected)
    const ctx = context(grant, head, source)
    if (!ctx) {
      return
    }
    const { watch, active } = ctx
    let approved: Quote | undefined
    function price() {
      const parsed = quote.safeParse(source.quote(head, watch))
      const now = source.now()
      if (
        parsed.success &&
        parsed.data.exclusiveLedgerId === ledgerId &&
        parsed.data.budgetId === watch.budgetId &&
        Number.isSafeInteger(now) &&
        now >= 0 &&
        Math.floor(now / 86_400_000) === parsed.data.utcDay &&
        active()
      ) {
        return parsed.data
      }
      return undefined
    }
    const host: WatchHost = {
      now: () => source.now(),
      resolve: () => (active() ? watch : undefined),
      delivery: () => source.delivery(head),
      accounting: () =>
        locked((claims) => {
          const q = price()
          if (!q || (approved && key('quote', q) !== key('quote', approved))) {
            return
          }
          approved = q
          return snapshot(claims, q)
        }),
      reserve: ({ signal, activation, before }): 'denied' | 'reserved' =>
        locked((claims, save) => {
          const { requestId, runId } = activation
          if (
            signal !== grant.signal ||
            !approved ||
            claims.some((row) => row.requestId === requestId || row.runId === runId) ||
            !receipts(store, ctx, 'unknown').some(
              (row) => row.requestId === requestId && row.runId === runId && row.seq === head.seq
            )
          ) {
            return 'denied'
          }
          const q = price()
          if (!q || key('quote', q) !== key('quote', approved)) {
            return 'denied'
          }
          const account = snapshot(claims, q)
          if (!account || key('account', account) !== key('account', before) || !permits(account)) {
            return 'denied'
          }
          save({ requestId, runId, binding: ctx.binding, quote: q })
          return 'reserved'
        })
    }
    return ideaWatch(store, grant, head, host)
  }

  function pending(grant: LensGrant, head: LensHead, source: LocalWatchSource): Reference[] {
    const ctx = context(grant, head, source)
    if (!ctx || !evaluateLens(grant, head)) {
      return []
    }
    return locked((claims) => {
      const refs = new Map<string, Reference>()
      for (const row of claims) {
        if (row.binding === ctx.binding && row.settlement === undefined) {
          refs.set(row.requestId, { requestId: row.requestId, runId: row.runId })
        }
      }
      for (const { requestId, runId } of receipts(store, ctx, 'unknown')) {
        const row = claims.find((entry) => entry.requestId === requestId)
        if (
          row
            ? row.binding === ctx.binding && row.runId === runId
            : source.ownsUnreserved?.(head, ctx.watch, { requestId, runId }) === true
        ) {
          refs.set(requestId, { requestId, runId })
        }
      }
      return ctx.active() ? [...refs.values()] : []
    })
  }

  function recover(grant: LensGrant, head: LensHead, source: LocalWatchSource, input: Reference) {
    const ref = reference.parse(input)
    const ctx = context(grant, head, source)
    if (!ctx || !evaluateLens(grant, head)) {
      return false
    }
    const { watch, active, resolved, target, principal } = ctx
    const matches = (row: Reference) => row.requestId === ref.requestId && row.runId === ref.runId
    const conflicts = (row: Reference) => row.requestId === ref.requestId || row.runId === ref.runId
    // Commit the terminal fact first. A crash before reconciliation leaves an idempotent replay.
    const settled = locked((claims, save) => {
      const row = claims.find(conflicts)
      if (!active()) {
        return false
      }
      if (row) {
        if (!matches(row) || row.binding !== ctx.binding || row.quote.budgetId !== watch.budgetId) {
          return false
        }
      } else if (
        (!receipts(store, ctx, 'unknown', ref.runId).some(matches) &&
          !receipts(store, ctx, 'settled', ref.runId).some(matches)) ||
        source.ownsUnreserved?.(head, watch, ref) !== true
      ) {
        return false
      }
      const evidence = source.outcome(head, watch, ref)
      if (evidence === undefined && row?.settlement !== undefined) {
        return active()
      }
      const proof = outcome.safeParse(evidence)
      if (
        !proof.success ||
        !matches(proof.data) ||
        proof.data.budgetId !== watch.budgetId ||
        !active()
      ) {
        return false
      }
      const { result } = proof.data
      if (!row) {
        return result.kind === 'neverStarted' ? 'absent' : false
      }
      if (
        result.kind === 'billed' &&
        (row.quote.utcDay !== result.utcDay || row.quote.unit !== result.unit)
      ) {
        return false
      }
      const settlement = result.kind === 'billed' ? result.units : 'neverStarted'
      if (row.settlement !== undefined) {
        return row.settlement === settlement
      }
      save({ ...row, settlement })
      return true
    })
    if (!settled) {
      return false
    }
    return locked((claims) => {
      if (!active()) {
        return false
      }
      if (settled === 'absent' && claims.some(conflicts)) {
        return false
      }
      if (!receipts(store, ctx, 'unknown', ref.runId).some(matches)) {
        return receipts(store, ctx, 'settled', ref.runId).some(matches)
      }
      reconcileActivation(
        store,
        { resolve: () => resolved, active, now: () => source.now() },
        principal,
        resolved,
        target,
        ref.runId,
        'settled'
      )
      return receipts(store, ctx, 'settled', ref.runId).some(matches)
    })
  }

  return { review, pending, recover }
}
