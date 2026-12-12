import { z } from 'zod'
import { PAPER_POSITION_LIMIT } from '../../shared/portfolio/desktop'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { key, requireThat, type Principal } from './contract'
import { applyHolding, type HoldingEvent, type HoldingReceipt } from './holding-rule/receipts'
import type { Receipts } from './receipts'
import { reserveActivations, ruleKey, targetKey, type Rule } from './triggers'

const input = lazyZodSchema(() => {
  const digest = z.string().regex(/^[a-f0-9]{64}$/)
  return z.strictObject({
    scope: digest,
    kind: z.enum(['project', 'bot']),
    revision: z.int().positive(),
    positions: z.int().positive().max(PAPER_POSITION_LIMIT),
    observedAt: z.int().positive(),
    lease: digest,
    mode: z.enum(['program', 'agent', 'both']),
    step: z.discriminatedUnion('action', [
      z.strictObject({ action: z.literal('reserve') }),
      z.strictObject({
        action: z.literal('settle'),
        target: z.enum(['program', 'agent']),
        runId: z.uuid(),
        requestId: digest
      })
    ])
  })
})

type PreviewInput = z.infer<typeof input>
export type EventInput = PreviewInput | HoldingEvent
export type Approval = Omit<PreviewInput, 'step'>
export type PreviewRun = Omit<Extract<PreviewInput['step'], { action: 'settle' }>, 'action'>
export type EventOutput =
  | HoldingReceipt
  | { action: 'reserved'; runs: PreviewRun[]; lease: string }
  | { action: 'settled'; runId: string; requestId: string }

export const previewLifetime = 120_000

function destination(kind: PreviewRun['target']) {
  return { kind, targetId: `saved-preview-${kind}`, targetVersion: '1' }
}

// One-shot receipts must match the original reservation, never a later overlap row.
function settleReservation(
  store: Receipts,
  p: Principal,
  r: Rule,
  occurrenceId: string,
  target: Rule['targets'][number],
  runId: string,
  requestId: string
) {
  const rk = ruleKey(p, r)
  requireThat(
    r.targets.some((t) => targetKey(p, t) === targetKey(p, target)) &&
      requestId === key('activation', rk, occurrenceId, target),
    'denied'
  )
  store.transaction((db) => {
    const result = db
      .prepare(
        `UPDATE activations SET state='settled'
       WHERE rule=? AND target=? AND run=? AND state='unknown'
       AND EXISTS (SELECT 1 FROM occurrences WHERE request=? AND rule=? AND run=? AND reason='reserved')`
      )
      .run(rk, targetKey(p, target), runId, requestId, rk, runId)
    requireThat(result.changes === 1, 'denied')
  })
}

export function applyEvent(store: Receipts, raw: EventInput): EventOutput {
  if ('holding' in raw) {
    return applyHolding(store, raw, settleReservation)
  }
  const { step, ...approval } = input.parse(raw)
  const { scope, kind, revision, observedAt, mode, lease } = approval
  const current = () => {
    const age = Date.now() - observedAt
    return age >= 0 && age <= previewLifetime
  }
  requireThat(current(), 'stale')
  // Scope includes installation, profile and typed owner generations. A fresh lease must not clear unknown runs.
  const principal: Principal = {
    hostId: 'local',
    projectId: key('saved-owner', kind, scope),
    workspaceId: scope,
    viewerId: scope,
    callerKey: 'saved-preview'
  }
  const source = {
    source: 'saved-manual',
    signal: 'confirmed-nonempty',
    version: '1',
    generation: revision
  }
  const rule: Rule = {
    ...source,
    ruleId: 'saved-preview',
    revision: 1,
    holdMs: 0,
    suppressMs: 0,
    maxLagMs: previewLifetime,
    overlap: 'skip',
    targets: mode === 'both' ? [destination('program'), destination('agent')] : [destination(mode)]
  }
  // Each committed revision has one live edge. A second approval cannot add targets to it.
  const occurrenceId = key('saved-confirmation', approval)
  if (step.action === 'settle') {
    const { target, runId, requestId } = step
    settleReservation(store, principal, rule, occurrenceId, destination(target), runId, requestId)
    return { action: 'settled', runId, requestId }
  }
  const { actions } = reserveActivations(
    store,
    { resolve: () => rule, active: current, now: Date.now },
    (target) => target.kind === 'program' || target.kind === 'agent',
    principal,
    rule.ruleId,
    { ...source, occurrenceId, seq: 1, observedAt, active: true, delivery: 'live' }
  )
  const runs = actions.map(({ target, requestId, runId }) => {
    requireThat(target.kind !== 'notify', 'denied')
    return { target: target.kind, requestId, runId }
  })
  return { action: 'reserved', runs, lease }
}
