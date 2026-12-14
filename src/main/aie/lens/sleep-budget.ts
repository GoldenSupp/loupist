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
    latest: z.record(z.string(), z.string())
  })
)
const record = { family: 'sleep_budget_ledger', scope: 'profile' } as const

export function permitsSleep(dailyAllocation: number, runs: { units: number }[], maxCost: number) {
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

// One profile-wide CAS row in loupist.sqlite. No evidence text or armed bit crosses a restart.
export async function sleepBudget(
  storage: Pick<StorageClient, 'read' | 'write'>,
  current: () => boolean,
  change?: { allocation: number } | { scope: string; findings: LensFinding[] },
  now = Date.now
) {
  const today = () => Math.floor(now() / 86_400_000)
  const day = today()
  const { version, body } = await storage.read(record, current)
  const state = ledger.parse(
    body ? JSON.parse(body.toString()) : { day, allocation: 0, runs: [], latest: {} }
  )
  requireThat(day >= state.day, 'stale')
  if (day > state.day) {
    state.day = day
    state.runs = []
  }
  let draft: LensFinding[] | undefined
  if (change && 'allocation' in change) {
    requireThat(Number.isSafeInteger(change.allocation) && change.allocation >= 0, 'invalid')
    requireThat(
      state.runs.reduce((sum, run) => sum + run.units, 0) * 10 <= change.allocation,
      'exhausted'
    )
    state.allocation = change.allocation
  } else if (change) {
    const { scope } = change
    const pending = new Map<string, string>()
    const eligible = change.findings.filter((f) => {
      if (f.userEdited || f.state === 'blocked' || !f.revisions.length) {
        return false
      }
      const watch = key('lens.brief.watch', scope, f.id)
      const digest = key('lens.brief.evidence', f.state, f.revisions)
      if (state.latest[watch] === digest) {
        return false
      }
      pending.set(watch, digest)
      return true
    })
    const requestId = key('lens.brief', scope, [...pending])
    const units = 1
    if (
      eligible.length &&
      !state.runs.some((r) => r.requestId === requestId) &&
      permitsSleep(state.allocation, state.runs, units)
    ) {
      for (const [watch, digest] of pending) {
        state.latest[watch] = digest
      }
      state.runs.push({ requestId, units })
      draft = eligible
    }
  }
  if (draft || (change && 'allocation' in change)) {
    await storage.write(
      record,
      version,
      Buffer.from(JSON.stringify(state)),
      () => current() && today() === day
    )
  }
  requireThat(current() && day === today(), 'denied')
  return { allocation: state.allocation, runs: state.runs.length, draft }
}
