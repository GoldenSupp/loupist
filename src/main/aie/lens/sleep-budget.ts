import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { LensFinding } from '../../../shared/loupist/lens'
import type { StorageClient } from '../../loupist/storage/client'
import { key, requireThat } from '../contract'

const ledger = lazyZodSchema(() =>
  z.strictObject({
    day: z.int().nonnegative(),
    allocation: z.int().nonnegative(),
    runs: z.array(z.strictObject({ requestId: z.string(), units: z.int().positive() })).max(4),
    latest: z.record(
      z.string(),
      z.union([
        z.string(),
        z.strictObject({ digest: z.string(), scope: z.string(), brief: z.string() })
      ])
    )
  })
)
export const sleepBudgetRecord = { family: 'sleep_budget_ledger', scope: 'profile' } as const

function permitsSleep(dailyAllocation: number, runs: { units: number }[], maxCost: number) {
  if (
    ![dailyAllocation, maxCost, ...runs.map((r) => r.units)].every(
      (n) => Number.isSafeInteger(n) && n >= 0
    ) ||
    maxCost === 0
  ) {
    return false
  }
  const used = runs.reduce((sum, run) => sum + BigInt(run.units), 0n)
  return runs.length < 4 && (used + BigInt(maxCost)) * 10n <= BigInt(dailyAllocation)
}

type Review = {
  scope: string
  findings: LensFinding[]
  run?: boolean
  allocation?: number
  dismiss?: number
  stop?: string
}

// One profile-wide CAS row in loupist.sqlite. No evidence text or armed bit crosses a restart.
export async function sleepBudget(
  storage: Pick<StorageClient, 'read' | 'write'>,
  current: () => boolean,
  change?: { allocation: number } | Review,
  now = Date.now
) {
  const today = () => Math.floor(now() / 86_400_000)
  const day = today()
  const { version, body } = await storage.read(sleepBudgetRecord, current)
  const state = ledger.parse(
    body ? JSON.parse(body.toString()) : { day, allocation: 0, runs: [], latest: {} }
  )
  requireThat(day >= state.day, 'stale')
  if (day > state.day) {
    state.day = day
    state.runs = []
  }
  let draft: LensFinding[] | undefined
  let dirty = false
  const briefs = new Map<string, LensFinding[]>()
  let hidden = false
  if (change?.allocation !== undefined) {
    const { allocation } = change
    requireThat(Number.isSafeInteger(allocation) && allocation >= 0, 'invalid')
    requireThat(state.runs.reduce((sum, run) => sum + run.units, 0) * 10 <= allocation, 'exhausted')
    state.allocation = allocation
    dirty = true
  }
  if (change && 'scope' in change) {
    const { scope, dismiss, stop } = change
    requireThat(dismiss === undefined || dismiss === version, 'stale')
    const watchId = (id: string) => key('lens.brief.watch', scope, id)
    const owner = key('lens.brief.scope', scope)
    const active = new Map<string, { digest: string; finding: LensFinding }>()
    const pending = new Map<string, string>()
    const eligible = change.findings.filter((finding) => {
      if (finding.userEdited || finding.state === 'blocked' || !finding.revisions.length) {
        return false
      }
      const watch = watchId(finding.id)
      const digest = key('lens.brief.evidence', finding.state, finding.revisions)
      active.set(watch, { digest, finding })
      const prior = state.latest[watch]
      if ((typeof prior === 'string' ? prior : prior?.digest) === digest) {
        return false
      }
      pending.set(watch, digest)
      return true
    })
    const requestId = key('lens.brief', scope, [...pending])
    const units = 1
    if (
      change.run !== false &&
      eligible.length &&
      !state.runs.some((r) => r.requestId === requestId) &&
      permitsSleep(state.allocation, state.runs, units)
    ) {
      for (const [watch, digest] of pending) {
        state.latest[watch] = { digest, scope: owner, brief: requestId }
      }
      state.runs.push({ requestId, units })
      draft = eligible
      dirty = true
    }
    const stopped = stop && watchId(stop)
    for (const [watch, saved] of Object.entries(state.latest)) {
      if (typeof saved === 'string' || saved.scope !== owner) {
        continue
      }
      if (dismiss !== undefined || stopped === watch) {
        // Retain the original deduplication digest after dismissal.
        state.latest[watch] = saved.digest
        dirty = true
        continue
      }
      const match = active.get(watch)
      if (!match || match.digest !== saved.digest) {
        hidden = true
        continue
      }
      const group = briefs.get(saved.brief) ?? []
      group.push(match.finding)
      briefs.set(saved.brief, group)
    }
  }
  let briefsVersion = version
  if (dirty) {
    const saved = await storage.write(
      sleepBudgetRecord,
      version,
      Buffer.from(JSON.stringify(state)),
      () => current() && today() === day
    )
    briefsVersion = saved.version
  }
  requireThat(current() && day === today(), 'denied')
  return {
    allocation: state.allocation,
    runs: state.runs.length,
    draft,
    drafts: [...briefs.values()],
    hidden,
    briefsVersion
  }
}
