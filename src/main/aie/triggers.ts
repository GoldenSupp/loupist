import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { id, time } from '../../shared/rpc-contract/aie-execution-params'
import type { Receipts } from './receipts'
import { key, owner, requireThat, type Principal } from './contract'

const source = lazyZodSchema(() =>
  z.strictObject({ source: id, generation: time.positive(), signal: id, version: id })
)
const destination = lazyZodSchema(() =>
  z.strictObject({
    kind: z.enum(['program', 'notify', 'agent']),
    targetId: id,
    targetVersion: id
  })
)
export const rule = lazyZodSchema(() =>
  source
    .extend({
      ruleId: id,
      revision: time.positive(),
      holdMs: time,
      suppressMs: time,
      maxLagMs: time,
      overlap: z.enum(['skip', 'merge', 'separate']),
      targets: z.array(destination).min(1).max(16)
    })
    .refine((r) => new Set(r.targets.map((t) => key('target', t))).size === r.targets.length)
)
export const signal = lazyZodSchema(() =>
  source.extend({
    seq: time.positive(),
    occurrenceId: id,
    observedAt: time,
    active: z.boolean(),
    delivery: z.enum(['live', 'replay', 'snapshot'])
  })
)
export type Rule = z.infer<typeof rule>
export type Signal = z.infer<typeof signal>
type Target = z.infer<typeof destination>
export const ruleState = lazyZodSchema(() =>
  z.strictObject({
    seq: time,
    at: time,
    armed: z.boolean(),
    since: time.optional(),
    blocked: z.boolean(),
    until: time
  })
)
type Decision = {
  reason: string
  requestId: string
  runId?: string
  target?: Target
}
export type Activation = {
  requestId: string
  runId: string
  target: Target
  ruleId: string
  revision: number
  source: string
  signal: string
  observedAt: number
  since: number
}

type Handoff = (p: Principal, a: Activation) => Promise<'running' | 'settled'>

export type EventHost = {
  resolve(p: Principal, ruleId: string): Rule | undefined
  active(p: Principal, r: Rule, target?: Target): boolean
  now(): number
  program?: Handoff
  notify?: Handoff
  agent?: Handoff
}

export function ruleKey(p: Principal, r: Rule) {
  return key('rule', owner(p), r.ruleId, r.revision, r.source, r.signal, r.version, r.generation)
}

export function targetKey(p: Principal, target: Target) {
  return key('target', owner(p), target)
}

export function reconcileActivation(
  store: Receipts,
  host: EventHost,
  p: Principal,
  r: Rule,
  target: Target,
  runId: string,
  state: 'running' | 'settled'
) {
  store.transaction((db) => {
    requireThat(
      key('config', host.resolve(p, r.ruleId)) === key('config', r) &&
        host.active(p, r, target) &&
        r.targets.some((t) => targetKey(p, t) === targetKey(p, target)),
      'denied'
    )
    db.prepare(
      "UPDATE activations SET state=? WHERE rule=? AND target=? AND run=? AND state!='settled'"
    ).run(state, ruleKey(p, r), targetKey(p, target), runId)
  })
}

// Only the authenticated signal owner can supply delivery mode and resolve a stored rule.
export function reserveActivations(
  store: Receipts,
  host: Pick<EventHost, 'resolve' | 'active' | 'now'>,
  supports: (target: Target) => boolean,
  p: Principal,
  ruleId: string,
  input: Signal
) {
  const r = rule.parse(host.resolve(p, ruleId))
  const s = signal.parse(input)
  const rk = ruleKey(p, r)
  const actions: Activation[] = []
  const decisions = store.transaction((db) => {
    requireThat(r.ruleId === ruleId && host.active(p, r), 'denied')
    requireThat(
      s.source === r.source &&
        s.signal === r.signal &&
        s.version === r.version &&
        s.generation === r.generation,
      'stale'
    )
    const row = db.prepare('SELECT state FROM rule_state WHERE rule=?').get(rk)
    const st: z.infer<typeof ruleState> = row
      ? ruleState.parse(JSON.parse(String(row.state)))
      : { seq: 0, at: 0, armed: true, blocked: false, until: 0 }
    function commit(rows: Decision[]) {
      db.prepare(
        'INSERT INTO rule_state VALUES(?,?) ON CONFLICT(rule) DO UPDATE SET state=excluded.state'
      ).run(rk, JSON.stringify(ruleState.parse(st)))
      for (const d of rows) {
        db.prepare('INSERT INTO occurrences VALUES(?,?,?,?,?) ON CONFLICT(request) DO NOTHING').run(
          d.requestId,
          rk,
          s.seq,
          d.reason,
          d.runId ?? null
        )
      }
      return rows
    }
    const lookup = db.prepare('SELECT run FROM occurrences WHERE request=? AND rule=?')
    const attempts = r.targets.map((target) => {
      const requestId = key('activation', rk, s.occurrenceId, target)
      return { target, requestId, prior: lookup.get(requestId, rk) }
    })
    const retire = (reason: string) =>
      commit(attempts.map(({ requestId }) => ({ reason, requestId })))
    if (s.seq <= st.seq || attempts.some(({ prior }) => prior)) {
      // A redelivery can occupy a new sequence but supplies no new signal or snapshot.
      if (s.seq > st.seq) {
        st.blocked ||= s.seq !== st.seq + 1
        st.seq = s.seq
      }
      return commit(
        attempts.map(({ target, requestId, prior }) => ({
          requestId,
          reason: 'duplicate',
          ...(typeof prior?.run === 'string' && host.active(p, r, target)
            ? { runId: prior.run }
            : {})
        }))
      )
    }
    const now = host.now()
    const gap = st.seq + 1 !== s.seq || st.blocked
    const lag = s.observedAt < st.at || s.observedAt > now || now - s.observedAt > r.maxLagMs
    if ((gap && s.delivery !== 'snapshot') || lag) {
      st.seq = s.seq
      st.blocked = true
      st.armed = false
      delete st.since
      return retire(lag ? 'late' : 'gap')
    }
    st.seq = s.seq
    st.at = s.observedAt
    st.blocked = false
    if (s.delivery !== 'live' || !s.active) {
      delete st.since
      st.armed = !s.active
      return s.delivery === 'live' ? retire('rearmed') : retire('restored')
    }
    if (!st.armed) {
      return retire('latched')
    }
    st.since ??= st.at
    const since = st.since
    if (st.at - since < r.holdMs) {
      return retire('holding')
    }
    st.armed = false
    const suppressed = st.at < st.until
    let fresh = false
    const rows = attempts.map(({ target, requestId }) => {
      const base = { requestId, target }
      if (!host.active(p, r, target) || !supports(target)) {
        return { ...base, reason: 'denied' }
      }
      if (suppressed) {
        return { ...base, reason: 'suppressed' }
      }
      fresh = true
      const tk = targetKey(p, target)
      const active = db
        .prepare(
          "SELECT run,state FROM activations WHERE target=? AND state IN ('unknown','running') ORDER BY state DESC LIMIT 1"
        )
        .get(tk)
      if (active && (active.state === 'unknown' || r.overlap !== 'separate')) {
        return {
          ...base,
          reason: active.state === 'unknown' ? 'reconcile' : r.overlap,
          runId: String(active.run)
        }
      }
      const runId = randomUUID()
      db.prepare("INSERT INTO activations VALUES(?,?,?,'unknown')").run(runId, rk, tk)
      actions.push({
        requestId,
        runId,
        target,
        ruleId: r.ruleId,
        revision: r.revision,
        source: s.source,
        signal: s.signal,
        observedAt: st.at,
        since
      })
      return { ...base, reason: 'reserved', runId }
    })
    if (fresh) {
      st.until = st.at + r.suppressMs
    }
    return commit(rows)
  })
  return { actions, decisions, rule: r }
}

export async function evaluate(
  store: Receipts,
  host: EventHost,
  p: Principal,
  ruleId: string,
  input: Signal
) {
  const {
    actions,
    decisions,
    rule: r
  } = reserveActivations(store, host, (target) => !!host[target.kind], p, ruleId, input)
  for (const a of actions) {
    const handoff = host[a.target.kind]
    requireThat(
      handoff &&
        key('config', host.resolve(p, ruleId)) === key('config', r) &&
        host.active(p, r, a.target),
      'denied'
    )
    const state = await handoff(p, structuredClone(a))
    requireThat(state === 'running' || state === 'settled', 'unverified')
    reconcileActivation(store, host, p, r, a.target, a.runId, state)
  }
  return decisions
}

export const observation = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    runId: id,
    generation: time.positive(),
    source: z.enum(['program', 'external', 'manual']),
    observedAt: time,
    seq: time.positive(),
    status: id,
    resultRef: id.optional()
  })
)

// Reports live on their own channel. No handle, stop authority or agent outcome is inferred.
export function observe(previous: z.infer<typeof observation> | undefined, raw: unknown) {
  const next = observation.parse(raw)
  if (previous) {
    requireThat(
      previous.runId === next.runId &&
        previous.source === next.source &&
        previous.generation === next.generation,
      'stale'
    )
    if (next.seq <= previous.seq) {
      return previous
    }
  }
  requireThat(
    next.seq === (previous?.seq ?? 0) + 1 && next.observedAt >= (previous?.observedAt ?? 0),
    'gap'
  )
  return next
}
