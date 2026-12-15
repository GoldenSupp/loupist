import { expect, test } from 'vitest'
import { fixture } from './fixture.test-support'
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

test('decimal equality preserves significant digits across scales without coercing prose', () => {
  const { input, grant } = fixture()
  const equal = (value: string, expected: string) => {
    input.readings[0].value = value
    input.computations[1].support[0].test = { op: 'equals', value: expected }
    return evaluateLens(grant, input.head)?.findings.get('check')?.state
  }
  expect(equal('-9007199254740992.100', '-9007199254740992.1')).toBe('supported')
  expect(equal('-9007199254740992.101', '-9007199254740992.1')).toBe('unmet')
  expect(equal('+9007199254740992.100', '9007199254740992.1')).toBe('supported')
  expect(equal('1e2', '100')).toBe('unmet')
})
