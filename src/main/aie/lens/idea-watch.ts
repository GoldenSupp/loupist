import { z } from 'zod'
import { id, time } from '../../../shared/rpc-contract/aie-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key } from '../contract'
import type { Receipts } from '../receipts'
import { evaluate, rule, type Activation, type EventHost, type Signal } from '../triggers'
import { current, evaluateLens, type LensGrant, type LensHead } from './lens'

const optIn = lazyZodSchema(() =>
  z.strictObject({
    computation: id,
    when: z.enum(['supported', 'contradicted']),
    automation: rule,
    budgetId: id
  })
)

const budget = lazyZodSchema(() =>
  z.strictObject({
    budgetId: id,
    revision: time.positive(),
    utcDay: time,
    dailyAllocation: time.positive(),
    maxCost: time.positive(),
    runs: z.array(z.strictObject({ requestId: id, units: time })).max(4)
  })
)

type OptIn = z.infer<typeof optIn>
export type SleepBudget = z.infer<typeof budget>
export type Reservation = {
  head: LensHead
  activation: Activation
  before: SleepBudget
  signal: AbortSignal
}

export type WatchHost = {
  now(): number
  delivery(head: LensHead): Pick<Signal, 'observedAt' | 'delivery' | 'occurrenceId'> | undefined
  resolve(head: LensHead): OptIn | undefined
  accounting(head: LensHead, watch: OptIn): SleepBudget | undefined
  // Atomically verify the grant, day, quote and ledger revision, then hold maxCost once.
  reserve(request: Reservation): 'reserved' | 'denied'
}

function allowance(host: WatchHost, head: LensHead, watch: OptIn) {
  const parsed = budget.safeParse(host.accounting(head, watch))
  const now = host.now()
  if (!parsed.success || !Number.isSafeInteger(now) || now < 0) {
    return
  }
  const account = parsed.data
  const { budgetId, utcDay, dailyAllocation, maxCost, runs } = account
  if (
    budgetId !== watch.budgetId ||
    utcDay !== Math.floor(now / 86_400_000) ||
    new Set(runs.map((r) => r.requestId)).size !== runs.length
  ) {
    return
  }
  // Each entry is settled usage or an outstanding maximum in the allocation's integer units.
  const used = runs.reduce((sum, run) => sum + BigInt(run.units), 0n)
  const permitted = runs.length < 4 && (used + BigInt(maxCost)) * 10n <= BigInt(dailyAllocation)
  return { account, permitted }
}

type Review = {
  head: LensHead
  computation: string
  digest: string
  state: OptIn['when']
  activation: Activation
}

// The only handoff is a returned review. No host program, agent or notification driver is used.
export async function ideaWatch(
  store: Receipts,
  grant: LensGrant,
  expected: LensHead,
  host?: WatchHost
): Promise<Review | undefined> {
  if (!host?.delivery || !host.accounting || !host.reserve || !host.resolve || !host.now) {
    return
  }
  if (!current(grant, expected)) {
    return
  }
  const parsed = optIn.safeParse(host.resolve(expected))
  if (!parsed.success) {
    return
  }
  const watch = parsed.data
  const { automation, computation, when } = watch
  if (automation.targets.length !== 1 || automation.targets[0].kind !== 'notify') {
    return
  }
  const initial = allowance(host, expected, watch)
  if (!initial) {
    return
  }
  const event = host.delivery(expected)
  if (!event) {
    return
  }
  const view = evaluateLens(grant, expected)
  const finding = view?.findings.get(computation)
  if (!view || !finding) {
    return
  }
  const { head } = view
  const { scope, seq, definitionRevision, fingerprint } = head
  const { ownerKind, storeWorkspaceId, sessionId } = scope
  const ruleId = key(
    'lens.watch',
    { ownerKind, storeWorkspaceId, sessionId },
    definitionRevision,
    fingerprint,
    watch
  )
  const resolved = { ...automation, ruleId }
  const { source, generation, signal, version } = automation
  const observation: Signal = {
    source,
    generation,
    signal,
    version,
    seq,
    occurrenceId: event.occurrenceId,
    observedAt: event.observedAt,
    delivery: initial.permitted ? event.delivery : 'snapshot',
    active: !finding.edited && finding.state === when
  }
  const active = () =>
    current(grant, head) && key('lens.optIn', host.resolve(head)) === key('lens.optIn', watch)

  let review: Review | undefined
  const adapter: EventHost = {
    now: () => host.now(),
    resolve: () => (active() ? resolved : undefined),
    active,
    notify: async (_, activation) => {
      const latest = allowance(host, head, watch)
      if (!latest?.permitted || latest.account.utcDay !== initial.account.utcDay) {
        return 'settled'
      }
      const before = latest.account
      if (
        !before.runs.some((run) => run.requestId === activation.requestId) &&
        active() &&
        host.reserve({ head, activation, before, signal: grant.signal }) === 'reserved'
      ) {
        review = { head, computation, digest: finding.digest, state: when, activation }
      }
      return 'settled'
    }
  }
  try {
    await evaluate(store, adapter, scope.principal, ruleId, observation)
  } catch (error) {
    if (error instanceof Error && error.message === 'denied' && !active()) {
      return
    }
    throw error
  }
  return review && active() ? review : undefined
}
