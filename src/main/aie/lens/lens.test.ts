import { expect, test } from 'vitest'
import { Receipts } from '../receipts'
import { fixture } from './fixture.test-support'
import { ideaWatch } from './idea-watch'
import { evaluateLens } from './lens'

test('corrections and withdrawals preserve edits and invalidate dependents', () => {
  const { grant, input } = fixture()
  const edit = { revision: 6, text: 'My interpretation' }
  input.computations[0].userEdit = edit
  const before = evaluateLens(grant, input.head)!
  expect(before.findings.get('dependent')).toMatchObject({ state: 'supported', edited: true })
  expect(before.findings.get('check')?.evidence[1]).toMatchObject({
    revision: 1,
    node: { revision: 2 },
    edge: { revision: 4, from: { id: 'other' }, to: { id: 'subject' } },
    citationRef: { revision: 5 },
    citation: { object: { revision: 'a' } }
  })
  const old = structuredClone(input)
  const correction = input.readings[1]
  input.head.seq++
  input.head.publishedRevision++
  correction.revision++
  correction.citation.object.revision = 'b'
  correction.citationRef.revision++
  correction.value = true
  const after = evaluateLens(grant, input.head)!
  expect(after.findings.get('check')).toMatchObject({
    state: 'contradicted',
    counterexamples: ['other']
  })
  expect(after.findings.get('dependent')?.state).toBe('blocked')
  expect(after.findings.get('dependent')?.digest).not.toBe(before.findings.get('dependent')?.digest)
  expect(evaluateLens(grant, old.head)).toBeUndefined()
  input.head.seq++
  input.readings.pop()
  const withdrawn = evaluateLens(grant, input.head)!
  expect(withdrawn.findings.get('check')?.state).toBe('blocked')
  expect(withdrawn.findings.get('dependent')?.state).toBe('blocked')
  expect(withdrawn.edits.get('dependent')).toEqual(edit)
  expect(old.readings[1].citation.object.revision).toBe('a')
})

test('rejects cycles, stale authority, duplicate streams and unsupported projections', () => {
  const { grant, input, controller } = fixture()
  const other = structuredClone(input)
  other.head.scope.ownerKind = 'standaloneBot'
  expect(evaluateLens(grant, other.head)).toBeUndefined()
  other.head.scope.ownerKind = 'project'
  other.head.scope.epoch = 'replacement'
  expect(evaluateLens(grant, other.head)).toBeUndefined()
  input.readings.push(input.readings[0])
  expect(evaluateLens(grant, input.head)).toBeUndefined()
  input.readings.pop()
  input.computations[1].requires.push('dependent')
  expect(evaluateLens(grant, input.head)).toBeUndefined()
  input.computations[1].requires.pop()
  Object.assign(input, { future: true })
  expect(evaluateLens(grant, input.head)).toBeUndefined()
  Reflect.deleteProperty(input, 'future')
  controller.abort()
  expect(evaluateLens(grant, input.head)).toBeUndefined()
})

test('missing authority, budget or unedited inputs suppress review', async ({ onTestFinished }) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { grant, input, host, controller } = fixture()
  expect(await ideaWatch(db, grant, input.head)).toBeUndefined()
  const disabled = { ...host, resolve: () => undefined }
  expect(await ideaWatch(db, grant, input.head, disabled)).toBeUndefined()
  const unknown = { ...host, accounting: () => undefined }
  expect(await ideaWatch(db, grant, input.head, unknown)).toBeUndefined()
  input.computations[1].userEdit = { revision: 8, text: 'Keep this' }
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  delete input.computations[1].userEdit
  input.head.seq++
  controller.abort()
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
})

test('occurrence IDs survive rearming, replay and UTC rollover', async ({ onTestFinished }) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { grant, input, host, account, reservations } = fixture()
  account.runs.push({ requestId: 'other-watch', units: 8 })
  const first = await ideaWatch(db, grant, input.head, host)
  expect(first?.state).toBe('supported')
  expect(reservations[0].activation.requestId).toBe(first?.activation.requestId)
  expect(reservations[0].signal).toBe(grant.signal)
  host.now = () => 86_400_000
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  account.utcDay++
  account.runs = []
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq = 2
  input.readings[1].value = true
  input.readings[1].revision++
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq = 3
  input.readings[1].value = false
  input.readings[1].revision++
  const next = await ideaWatch(db, grant, input.head, host)
  expect(next?.state).toBe('supported')
  expect(next?.activation.requestId).not.toBe(first?.activation.requestId)
  input.head.seq = 2
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq = 4
  input.readings[1].value = true
  await ideaWatch(db, grant, input.head, host)
  input.head.seq = 5
  input.readings[1].value = false
  host.delivery = () => ({ delivery: 'live', observedAt: host.now(), occurrenceId: 'event-1' })
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq = 6
  host.delivery = () => ({ delivery: 'replay', observedAt: host.now(), occurrenceId: 'replay' })
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
})

test('four runs exhaust the day even with unused units', async ({ onTestFinished }) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { grant, input, host, account } = fixture()
  account.runs = ['a', 'b', 'c', 'd'].map((requestId) => ({ requestId, units: 1 }))
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  account.runs.pop()
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq++
  input.readings[1].value = true
  await ideaWatch(db, grant, input.head, host)
  input.head.seq++
  input.readings[1].value = false
  expect((await ideaWatch(db, grant, input.head, host))?.state).toBe('supported')
})

test('fractional headroom cannot round up or cause a catch-up after midnight', async ({
  onTestFinished
}) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { grant, input, host, account } = fixture()
  account.runs.push({ requestId: 'other-watch', units: 8 })
  account.dailyAllocation = 99
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq++
  account.utcDay++
  account.runs = []
  host.now = () => 86_400_000
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq++
  input.readings[1].value = true
  await ideaWatch(db, grant, input.head, host)
  input.head.seq++
  input.readings[1].value = false
  expect((await ideaWatch(db, grant, input.head, host))?.state).toBe('supported')
})

test('revocation during handoff suppresses review', async ({ onTestFinished }) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { grant, input, host, controller, reservations } = fixture()
  const pending = ideaWatch(db, grant, input.head, host)
  controller.abort()
  expect(await pending).toBeUndefined()
  expect(reservations[0].signal.aborted).toBe(true)
})

test('a bot counterexample needs a scoped review target and recovery after gaps', async ({
  onTestFinished
}) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { grant, input, host } = fixture()
  const project = structuredClone(input.head)
  input.head.scope.ownerKind = 'standaloneBot'
  const rule = host.resolve(input.head)!
  host.resolve = () => rule
  rule.computation = 'check'
  rule.when = 'contradicted'
  input.readings[1].value = true
  rule.automation.targets[0].kind = 'program'
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  rule.automation.targets[0].kind = 'notify'
  expect(await ideaWatch(db, grant, project, host)).toBeUndefined()
  input.head.seq = 3
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  const recover = {
    ...host,
    delivery: () => ({ occurrenceId: 'sync', observedAt: 100, delivery: 'snapshot' as const })
  }
  input.head.seq++
  input.readings[1].value = false
  expect(await ideaWatch(db, grant, input.head, recover)).toBeUndefined()
  input.head.seq++
  input.readings[1].value = true
  expect((await ideaWatch(db, grant, input.head, host))?.state).toBe('contradicted')
})

test('decimal equality preserves significant digits across scales without coercing prose', () => {
  const { input, grant } = fixture()
  const equal = (value: string, expected: string) => {
    input.readings[0].value = value
    input.computations[1].support[0].test = { op: 'equals', value: expected }
    return evaluateLens(grant, input.head)?.findings.get('check')?.state
  }
  expect(equal('-9007199254740992.100', '-9007199254740992.1')).toBe('supported')
  expect(equal('-9007199254740992.101', '-9007199254740992.1')).toBe('unmet')
  expect(equal('1e2', '100')).toBe('unmet')
})

test('a falsifier has one free occurrence across sessions and none after revocation', async ({
  onTestFinished
}) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { input, grant, host, account, reservations, controller } = fixture()
  const watch = host.resolve(input.head)!
  watch.computation = 'check'
  watch.when = 'contradicted'
  host.resolve = () => watch
  account.dailyAllocation = 0
  input.readings[1].value = true
  const first = await ideaWatch(db, grant, input.head, host)
  expect(first?.state).toBe('contradicted')
  input.head.scope.sessionId = 'another'
  input.head.scope.principal.callerKey = 'new-caller'
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
  input.head.seq++
  input.readings[1].value = false
  await ideaWatch(db, grant, input.head, host)
  delete host.accounting
  delete host.reserve
  input.head.seq++
  input.readings[1].value = true
  expect((await ideaWatch(db, grant, input.head, host))?.activation.ruleId).toBe(
    first?.activation.ruleId
  )
  expect(reservations).toHaveLength(0)
  controller.abort()
  expect(await ideaWatch(db, grant, input.head, host)).toBeUndefined()
})
