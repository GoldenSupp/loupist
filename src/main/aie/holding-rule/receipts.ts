import { z } from 'zod'
import { holdingRule } from '../../../shared/automations/holding-rule'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key, requireThat, type Principal } from '../contract'
import type { Receipts } from '../receipts'
import { reserveActivations, targetKey, type Rule } from '../triggers'
import { holdingRulesEnabled } from './qualification'

const event = lazyZodSchema(() => {
  const digest = z.string().regex(/^[0-9a-f]{64}$/)
  return z.strictObject({
    holding: holdingRule,
    scope: digest,
    kind: z.enum(['project', 'bot']),
    route: digest,
    generation: z.int().positive(),
    revision: z.int().positive(),
    positions: z.int().nonnegative(),
    observedAt: z.int().positive(),
    settlement: z.strictObject({ requestId: digest, runId: z.uuid() }).optional()
  })
})

export type HoldingEvent = z.infer<typeof event>
export type HoldingReceipt = {
  action: 'holding'
  reason: string
  reservation?: NonNullable<HoldingEvent['settlement']>
}

export function holdingOwner({ kind, scope }: HoldingEvent): Principal {
  return {
    hostId: 'local',
    projectId: key('holding-owner', kind, scope),
    workspaceId: scope,
    viewerId: scope,
    callerKey: 'saved-holdings-rule'
  }
}

type Target = Rule['targets'][number]
function destination(kind: Target['kind']): Target {
  return { kind, targetId: `holding-${kind}`, targetVersion: '1' }
}

export function applyHolding(
  store: Receipts,
  raw: HoldingEvent,
  settle: (
    store: Receipts,
    p: Principal,
    r: Rule,
    id: string,
    target: Target,
    run: string,
    request: string
  ) => void
): HoldingReceipt {
  requireThat(holdingRulesEnabled(), 'denied')
  const e = event.parse(raw)
  const { holding, route, generation, revision, positions, observedAt, settlement } = e
  requireThat(revision >= generation, 'stale')
  const p = holdingOwner(e)
  const { mode, minimum, holdSeconds, suppressSeconds } = holding
  const target = destination(mode === 'chat' ? 'agent' : mode === 'notify' ? 'notify' : 'program')
  const source = { source: 'saved-manual', signal: 'minimum-positions', version: '1', generation }
  const rule: Rule = {
    ...source,
    ruleId: key('holding-rule', route, holding),
    revision: 1,
    holdMs: holdSeconds * 1000,
    suppressMs: suppressSeconds * 1000,
    maxLagMs: 120000,
    overlap: 'skip',
    targets: [target]
  }
  const occurrenceId = key('holding-revision', e.scope, revision)
  if (settlement) {
    settle(store, p, rule, occurrenceId, target, settlement.runId, settlement.requestId)
    return { action: 'holding', reason: 'settled', reservation: settlement }
  }
  // Direct and conditional chat admissions share an uncertainty barrier across leases.
  if (mode === 'chat' || mode === 'continue') {
    const blocked = store.transaction((db) =>
      db
        .prepare("SELECT 1 FROM activations WHERE target IN (?,?) AND state='unknown' LIMIT 1")
        .get(targetKey(p, destination('agent')), targetKey(p, destination('program')))
    )
    if (blocked) {
      return { action: 'holding', reason: 'reconcile' }
    }
  }
  const { actions, decisions } = reserveActivations(
    store,
    { resolve: () => rule, active: holdingRulesEnabled, now: Date.now },
    (t) => t.kind === target.kind,
    p,
    rule.ruleId,
    {
      ...source,
      occurrenceId,
      seq: revision - generation + 1,
      observedAt,
      active: positions >= minimum,
      delivery: 'live'
    }
  )
  const run = actions[0]
  return run
    ? {
        action: 'holding',
        reason: 'reserved',
        reservation: { runId: run.runId, requestId: run.requestId }
      }
    : { action: 'holding', reason: decisions[0].reason }
}
