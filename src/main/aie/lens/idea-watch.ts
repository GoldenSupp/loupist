import { z } from 'zod'
import type { Figure, LensFinding } from '../../../shared/loupist/lens'
import { parseComparison } from '../../../shared/lens-perspective'
import { id, time } from '../../../shared/rpc-contract/aie-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key } from '../contract'
import type { Receipts } from '../receipts'
import { evaluate, rule, type Activation, type EventHost, type Signal } from '../triggers'
import { permitsSleep } from './sleep-budget'
import {
  current,
  evaluateLens,
  matchesTest,
  type LensGrant,
  type LensInput,
  type LensHead
} from './lens'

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
    dailyAllocation: time,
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
  accounting?(head: LensHead, watch: OptIn): SleepBudget | undefined
  // Atomically verify the grant, day, quote and ledger revision, then hold maxCost once.
  reserve?(request: Reservation): 'reserved' | 'denied'
}

function allowance(host: WatchHost, head: LensHead, watch: OptIn) {
  const parsed = budget.safeParse(host.accounting?.(head, watch))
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
  const permitted = permitsSleep(dailyAllocation, runs, maxCost)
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
  if (!host?.delivery || !host.resolve || !host.now) {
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
  const free = when === 'contradicted'
  const initial = free ? undefined : allowance(host, expected, watch)
  if (!free && !initial) {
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
  const { ownerKind, storeWorkspaceId, principal } = scope
  const ruleId = key(
    'lens.watch',
    { ownerKind, storeWorkspaceId },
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
    delivery: free || initial?.permitted ? event.delivery : 'snapshot',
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
      if (free && active()) {
        review = { head, computation, digest: finding.digest, state: when, activation }
        return 'settled'
      }
      if (!initial || !host.reserve) {
        return 'settled'
      }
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
    const owner = { ...principal, callerKey: key('lens.watch.owner', ownerKind, storeWorkspaceId) }
    await evaluate(store, adapter, owner, ruleId, observation)
  } catch (error) {
    if (error instanceof Error && error.message === 'denied' && !active()) {
      return
    }
    throw error
  }
  return review && active() ? review : undefined
}

export function observationIdea(
  id: string,
  label: string,
  counter: string,
  witnesses: Figure[]
): LensFinding {
  const test = parseComparison(counter)
  const contradicted = witnesses.some(
    (hit) => hit.contested || (test && matchesTest(test, hit.observation.value.value))
  )
  return {
    id,
    label,
    requires: [],
    userEdited: false,
    state: !test || !witnesses.length ? 'blocked' : contradicted ? 'contradicted' : 'supported',
    revisions: witnesses.map((hit) => hit.revisionId),
    values: witnesses.map((hit) => hit.observation.value.value)
  }
}

export function evaluatedIdeas(input: LensInput, signal: AbortSignal): LensFinding[] {
  const cut = evaluateLens({ signal, current: () => input }, input.head)
  if (!cut) {
    throw new Error('denied')
  }
  const values = new Map(input.readings.map((r) => [r.stream, String(r.value)]))
  const results = new Map<string, LensFinding>()
  for (const { id, state, evidence, requires, edited } of cut.findings.values()) {
    const p = evidence[0]?.provenance
    const dependencies = requires.map((parent) => results.get(parent)!)
    const sources = new Map<string, string>()
    for (const parent of dependencies) {
      parent.revisions.forEach((revision, i) => sources.set(revision, parent.values[i]))
    }
    for (const reading of evidence) {
      sources.set(reading.citation.object.revision, values.get(reading.stream)!)
    }
    results.set(id, {
      id,
      label: p ? [p.measurement, p.unit].join(' · ') : id,
      state,
      requires,
      userEdited: edited,
      revisions: [...sources.keys()],
      values: [...sources.values()]
    })
  }
  return [...results.values()]
}

export type WatchCursor = { seq: number; digest: string }
export function ideaWatchChange(
  previous: WatchCursor | undefined,
  seq: number,
  finding: LensFinding
) {
  if (previous && seq <= previous.seq) {
    return
  }
  const digest = key('lens.watch.change', finding.id, finding.state, finding.revisions)
  return {
    cursor: { seq, digest },
    alert: previous?.digest !== digest && finding.state === 'contradicted'
  }
}
