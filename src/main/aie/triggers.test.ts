import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test } from 'vitest'
import { Receipts } from './receipts'
import {
  evaluate,
  observe,
  type EventHost,
  type Signal,
  type Rule,
  type Activation
} from './triggers'

const p = {
  hostId: 'local-installation',
  workspaceId: 'folder:one',
  projectId: 'project',
  viewerId: 'owner',
  callerKey: 'program'
}
const src = { source: 'fixture', generation: 1, signal: 'high', version: '1' }
const program = { kind: 'program', targetId: 'run', targetVersion: '1' } as const
const config: Rule = {
  ...src,
  ruleId: 'r',
  revision: 1,
  holdMs: 0,
  suppressMs: 0,
  maxLagMs: 10,
  overlap: 'separate',
  targets: [program]
}
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})
function fixture(changes: Partial<Rule> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'aie-triggers-'))
  dirs.push(dir)
  const path = join(dir, 'test.db')
  const rule = { ...config, ...changes }
  const actions: Activation[] = []
  const state = { now: 0, lost: false, revoked: false, denied: false, models: 0 }
  const host: EventHost = {
    now: () => state.now,
    resolve: () => rule,
    active: (_, r, target) =>
      !state.revoked && r.revision === rule.revision && !(target && state.denied),
    agent: async () => {
      state.models++
      return 'settled'
    },
    program: async (_, a) => {
      actions.push(a)
      if (state.lost) {
        throw new Error('lost')
      }
      return 'settled'
    }
  }
  async function deliver(
    seq: number,
    active = true,
    extra: Partial<Signal> = {},
    store?: Receipts
  ) {
    const db = store ?? new Receipts(path)
    state.now = seq
    try {
      const rows = await evaluate(db, host, p, 'r', {
        ...src,
        seq,
        active,
        delivery: 'live',
        occurrenceId: `e${seq}`,
        observedAt: seq,
        ...extra
      })
      return rows[0]!
    } finally {
      if (!store) {
        db.close()
      }
    }
  }
  return { state, path, deliver, actions, host }
}

test('one program activation in a burst, no model fallback after restart or missing capability', async () => {
  const { path, state, actions, deliver, host } = fixture()
  const store = new Receipts(path)
  try {
    for (let i = 1; i <= 500; i++) {
      await deliver(i, true, {}, store)
    }
  } finally {
    store.close()
  }
  expect(await deliver(500)).toMatchObject({ reason: 'duplicate' })
  await deliver(501, false)
  expect(await deliver(502, true, { occurrenceId: 'e2' })).toMatchObject({ reason: 'duplicate' })
  await deliver(503, false)
  delete host.program
  expect(await deliver(504)).toMatchObject({ reason: 'denied' })
  expect(actions).toHaveLength(1)
  expect(state.models).toBe(0)
})

test('renumbered inactive occurrences advance the cursor without rearming', async () => {
  const { actions, deliver, state } = fixture()
  expect((await deliver(1, false)).reason).toBe('rearmed')
  const first = await deliver(2)
  expect(first.reason).toBe('reserved')
  const retry = { occurrenceId: 'e1' }
  const repeated = await deliver(3, false, retry)
  expect((await deliver(3, false, retry)).reason).toBe('duplicate')
  expect((await deliver(4)).reason).toBe('latched')
  expect(repeated.reason).toBe('duplicate')
  expect(actions).toHaveLength(1)
  expect((await deliver(5, false)).reason).toBe('rearmed')
  const fresh = await deliver(6)
  expect(fresh.reason).toBe('reserved')
  expect(actions.map((a) => a.runId)).toEqual([first.runId, fresh.runId])
  expect(state.models).toBe(0)
})

test('an old active occurrence cannot consume a new edge after a restart', async () => {
  const { actions, deliver } = fixture()
  const first = await deliver(1)
  await deliver(2, false)
  const positive = await deliver(3, true, { occurrenceId: 'e1', observedAt: 1 })
  expect(positive).toMatchObject({ reason: 'duplicate', runId: first.runId })
  expect((await deliver(4)).reason).toBe('reserved')
  expect(actions).toHaveLength(2)
})

test('duplicate inactive snapshots cannot reset a hold or recover a missing sequence', async () => {
  const { actions, deliver } = fixture({ holdMs: 2 })
  await deliver(1, false)
  await deliver(2)
  const copy = { occurrenceId: 'e1', delivery: 'snapshot' as const }
  expect((await deliver(3, false, copy)).reason).toBe('duplicate')
  expect((await deliver(4)).reason).toBe('reserved')
  expect((await deliver(6, false, copy)).reason).toBe('duplicate')
  expect((await deliver(7)).reason).toBe('gap')
  expect((await deliver(8, false, { delivery: 'snapshot' })).reason).toBe('restored')
  await deliver(9)
  await deliver(10)
  expect((await deliver(11)).reason).toBe('reserved')
  expect(actions).toHaveLength(2)
})

test('partial handoff loss holds every uncertain target including unsent ones', async () => {
  const { actions, deliver, state } = fixture({
    targets: [program, { kind: 'agent', targetId: 'chat', targetVersion: '1' }]
  })
  state.lost = true
  await expect(deliver(1)).rejects.toThrow('lost')
  state.lost = false
  expect(await deliver(1)).toMatchObject({ reason: 'duplicate' })
  await deliver(2, false)
  expect(await deliver(3)).toMatchObject({ reason: 'reconcile', runId: actions[0]!.runId })
  expect(actions).toHaveLength(1)
  expect(state.models).toBe(0)
})

test('revocation during program execution leaves later targets on hold through replay', async () => {
  const { host, deliver, state } = fixture({
    targets: [program, { kind: 'agent', targetId: 'chat', targetVersion: '1' }]
  })
  host.program = async () => {
    state.revoked = true
    return 'settled'
  }
  await expect(deliver(1)).rejects.toThrow('denied')
  state.revoked = false
  expect((await deliver(1)).reason).toBe('duplicate')
  await deliver(2, false)
  expect((await deliver(3)).reason).toBe('reconcile')
  expect(state.models).toBe(0)
})

test('gaps require a fresh snapshot, replay never activates or supplies elapsed hold time', async () => {
  const { deliver, actions } = fixture({ holdMs: 2 })
  expect((await deliver(1)).reason).toBe('holding')
  expect((await deliver(3)).reason).toBe('gap')
  expect((await deliver(4)).reason).toBe('gap')
  expect((await deliver(5, true, { delivery: 'snapshot' })).reason).toBe('restored')
  expect((await deliver(6)).reason).toBe('latched')
  await deliver(7, false)
  await deliver(8, true, { delivery: 'replay' })
  await deliver(9, false)
  await deliver(10)
  await deliver(11)
  expect((await deliver(12, true, { occurrenceId: 'e8' })).reason).toBe('duplicate')
  await deliver(13, false)
  expect((await deliver(14, true, { observedAt: 1 })).reason).toBe('late')
  await deliver(15, false, { delivery: 'snapshot' })
  await deliver(16)
  await deliver(17)
  expect((await deliver(18)).reason).toBe('reserved')
  expect(actions).toHaveLength(1)
})

test('stale generations, revoked access, denied targets and suppressed occurrences cannot replay', async () => {
  const { deliver, actions, state } = fixture({ suppressMs: 4 })
  await expect(deliver(1, true, { generation: 2 })).rejects.toThrow('stale')
  state.revoked = true
  await expect(deliver(1)).rejects.toThrow('denied')
  state.revoked = false
  await deliver(1)
  await deliver(2, false)
  expect((await deliver(3)).reason).toBe('suppressed')
  await deliver(4, false)
  expect((await deliver(5, true, { occurrenceId: 'e3' })).reason).toBe('duplicate')
  state.denied = true
  await deliver(6, false)
  expect((await deliver(7)).reason).toBe('denied')
  state.denied = false
  await deliver(8, false)
  expect((await deliver(9, true, { occurrenceId: 'e7' })).reason).toBe('duplicate')
  expect(actions).toHaveLength(1)
})

test('external observations have no control handle or continuation and require an ordered stream', () => {
  const data = {
    version: 1,
    runId: 'fixture',
    generation: 1,
    source: 'external',
    status: 'done',
    seq: 1,
    observedAt: 1
  }
  const stored = observe(undefined, data)
  expect(observe(stored, { ...data, status: 'changed' })).toEqual(stored)
  expect(() => observe(stored, { ...data, seq: 3 })).toThrow('gap')
  expect(() => observe(stored, { ...data, action: 'cancel' })).toThrow()
})
