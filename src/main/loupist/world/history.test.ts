import { expect, test } from 'vitest'
import type { WorldEdit } from '../../../shared/world-editor'
import { decode, encode, evidence, replay } from './history'
import type { Reviewed } from '../graph/publication'
import { fixture } from '../lens/fixture.test-support'
import type { AuthorTurn } from './operation'
import { editSchema } from './validation'

const destination = 'a'.repeat(64)
const config = { scopeEpoch: '1', configRevision: '2' }
const author = 'b'.repeat(64)
const original = {
  op: 'save' as const,
  requestId: '025c1ed7-14c3-4aa9-91eb-b1c2ea610dce',
  reviewed: true as const,
  available: true,
  source: '🐋 앞 한글 한글 끝',
  title: 'Note',
  start: 8,
  end: 10,
  from: 'Origin',
  relation: 'supports',
  to: 'Destination'
}
const recordedAt = '2026-01-01T00:00:00.000Z'
function save(input: WorldEdit) {
  const edit = editSchema.parse(input)
  if (edit.op !== 'save') {
    throw new Error('invalid')
  }
  const pin = { ...evidence(destination, edit), binding: 'f'.repeat(64), grantEpoch: '1' }
  return { author, recordedAt, edit, pin }
}

test('a replayed withdrawal cannot resurrect a prior citation or substitute a draft', () => {
  const first = save(original)
  const id = first.pin.object.revision
  const draft = save({
    ...original,
    previousRevisionId: id,
    from: 'Revised',
    requestId: '3a3ec407-131d-4774-b818-5545d79856e0',
    available: false
  })
  const remove = {
    author,
    recordedAt,
    edit: {
      op: 'remove' as const,
      requestId: '1127f903-2992-4f49-a391-a68ae283c28d',
      revisionId: id
    }
  }
  const open = (bytes: Buffer) =>
    replay(destination, author, decode(bytes, destination, config).changes)
  const before = open(encode(destination, config, [first, draft], []))
  expect(before.records.get(id)?.revision).toMatchObject({
    current: false,
    available: true,
    from: 'Origin'
  })
  const encoded = encode(destination, config, [first, draft, remove], [])
  const after = open(encoded)
  expect(
    [...after.records.values()].map(({ revision: r }) => [r.from, r.current, r.available])
  ).toEqual([
    ['Origin', false, false],
    ['Revised', true, false]
  ])
  expect(() => open(Buffer.from(encoded.toString().replace('"schema":1', '"schema":2')))).toThrow()
  expect(() => decode(encoded, destination, { ...config, scopeEpoch: '2' })).toThrow()
})

test('equal excerpts at different offsets cannot exchange their author evidence', () => {
  const row = save(original)
  expect(row.pin.selection).toEqual({ start: 16, end: 22 })
  const moved = { ...row, edit: { ...row.edit, start: 5, end: 7 } }
  expect(() => replay(destination, author, [moved])).toThrow('invalid')
  expect(() => save({ ...original, start: 1 })).toThrow()
})

function lensTurn(): AuthorTurn {
  const identity = fixture().input.head.scope
  return {
    profileId: 'profile',
    directory: '',
    identity,
    revoked: new Int32Array(1),
    allowed: () => true,
    native: {
      author: () => {
        throw new Error('unexpected native call')
      }
    },
    value: {
      purpose: 'graph',
      scope: {
        host: 'local',
        kind: 'project',
        viewer: identity.principal.viewerId,
        owner: identity.principal.projectId,
        workspace: identity.principal.workspaceId,
        sessionId: identity.sessionId,
        view: 'lens'
      }
    }
  }
}

test('a seventeenth source is rejected on write and isolated on replay of old journals', () => {
  const history = replay(destination, author, [], 'lens')
  let requires: string[] = []
  for (let seq = 1; seq <= 18; seq++) {
    const row = save({
      ...original,
      requestId: `025c1ed7-14c3-4aa9-91eb-${String(seq).padStart(12, '0')}`,
      source: '12 USD',
      start: 0,
      end: 2,
      lens: { measurement: 'Sales', unit: 'USD', support: '>10', requires, when: 'supported' }
    })
    if (seq <= 16) {
      history.check(row.edit)
    } else {
      expect(() => history.check(row.edit)).toThrow('unsupported')
    }
    history.apply(row, seq)
    requires = [row.pin.object.revision]
  }
  const publication: Reviewed | undefined = history.publication(lensTurn(), config).publication
  expect(publication?.lens?.input.computations).toHaveLength(16)
  expect(publication?.citations.filter((row) => !row.value)).toHaveLength(2)
})

test('a decimal perspective can depend only on unchanged, included Lens revisions', () => {
  const lens = {
    measurement: 'Rate Q4',
    unit: '%',
    support: '>2',
    counter: '<0',
    requires: [],
    when: 'supported' as const
  }
  const parent = save({ ...original, source: '표 2.00 %', start: 2, end: 6, lens })
  const id = parent.pin.object.revision
  const child = save({
    ...parent.edit,
    requestId: '4267db04-dc64-47df-96f5-e9b2890e4f5f',
    lens: { ...lens, requires: [id] }
  })
  const replace = save({
    ...parent.edit,
    requestId: '8094ac91-8998-47ca-b034-10ef8a0f9135',
    previousRevisionId: id,
    source: '표 2.01 %'
  })
  expect(() => replay(destination, author, [parent])).toThrow('denied')
  const originalCut = replay(destination, author, [parent, child], 'lens')
  expect(() =>
    originalCut.check({ ...replace.edit, lens: { ...lens, requires: [child.pin.object.revision] } })
  ).toThrow('stale')
  const bytes = encode(destination, config, [parent, child, replace], [])
  const changed = replay(destination, author, decode(bytes, destination, config).changes, 'lens')
  const turn = lensTurn()
  expect(originalCut.publication(turn, config).publication).toMatchObject({
    lens: { input: { head: { seq: 2 } } }
  })
  expect(changed.publication(turn, config).publication).toMatchObject({
    lens: { input: { head: { seq: 3 }, computations: [{ userEdit: { revision: 3 } }] } }
  })
  expect(changed.records.get(id)?.revision.source).toBe('표 2.00 %')
  expect(() =>
    changed.check({ ...child.edit, requestId: '4411987a-daba-4903-ad29-ce7db84958a3' })
  ).toThrow('stale')
  for (const [source, start, end] of [
    ['1.20', 0, 3],
    ['1,200', 2, 5],
    ['1e3', 2, 3],
    ['-3', 1, 2]
  ]) {
    expect(editSchema.safeParse({ ...parent.edit, source, start, end }).success).toBe(false)
  }
})

test('a decimal reading cannot borrow a sign, digits or unit from outside its declared quantity', () => {
  const make = (source: string, selected: string, unit: string) => {
    const start = source.lastIndexOf(selected)
    return editSchema.safeParse({
      ...original,
      source,
      start,
      end: start + selected.length,
      lens: { measurement: 'Amount', unit, support: '>0', requires: [], when: 'supported' }
    }).success
  }
  expect(make('앞 🪴\r\n-12.00 뒤 -12.00 kg', '-12.00', 'kg')).toBe(true)
  expect(make('Updated. 3 kg yesterday', '3', 'kg')).toBe(true)
  expect(make('온도 = -0.030 °C.', '-0.030', '°C')).toBe(true)
  expect(make('| Revenue | +11.8% |', '+11.8', '%')).toBe(true)
  expect(make('| 営業利益率 | 10.0％ |', '10.0', '％')).toBe(true)
  for (const source of [
    'Margin (14.25%) rose.',
    '（14.25％）',
    'It rose to 14.25%, per the filing.',
    'Margin was 14.25%. P/E rose.',
    '|14.25%|Margin|',
    '| Previous | Current |\n| 13.5% | 14.25% |',
    '| 営業利益率 | 11.9% | 14.25% | 7.8% |',
    'Marge «14.25 %» — stable.',
    'Yield: 14.25%—unchanged.',
    '利益率は14.25%です。',
    '14.25% 円安の影響',
    '增幅在14.25%左右。',
    '14.25%는 배당수익률이다.',
    '영업이익률은 14.25%로 상승했다.',
    'NOVA의 2025년 영업이익률은 14.25%다.'
  ]) {
    expect(make(source, '14.25', '%'), source).toBe(true)
  }
  for (const suffix of [
    'p',
    ' pt',
    'pts.',
    ' percentage points',
    ' bp',
    ' BPS',
    '포인트다.',
    ' ポイント',
    '个百分点',
    '个基点',
    ' 퍼센트 포인트',
    ' (퍼센트포인트)',
    '배로',
    ' パーセント・ポイント',
    ' ppts',
    '/yr',
    ' per year',
    '2',
    'です2',
    '다/년',
    '²',
    '·kg',
    '×2'
  ]) {
    expect(make(`14.25%${suffix}`, '14.25', '%'), suffix).toBe(false)
  }
  for (const [source, selected, unit] of [
    ['| Revenue | +11.8% |', '11.8', '%'],
    ['14.25％ｐ', '14.25', '%'],
    ['−(14.25%)', '14.25', '%'],
    ['| Loss | (14.25%) |', '14.25', '%'],
    ['ratio/(14.25%)', '14.25', '%'],
    ['(14.25%]', '14.25', '%'],
    ['(14.25) %', '14.25', '%'],
    ['1\u202f200 kg', '200', 'kg'],
    ['1\u00a0200 kg', '200', 'kg'],
    ['1 200 kg', '1', 'kg'],
    ['1e−3 kg', '1', 'kg'],
    ['1·200 kg', '200', 'kg'],
    ['1／ 200 kg', '200', 'kg'],
    ['1×10^200 kg', '200', 'kg'],
    ['1 × 10 ^ 200 kg', '200', 'kg'],
    ['1 x 10^3 kg', '1', 'x'],
    ['1 kg per day', '1', 'kg'],
    ['1e -3 kg', '-3', 'kg'],
    ['− 3 kg', '3', 'kg'],
    ['−\u20093 kg', '3', 'kg'],
    ['+3 kg', '3', 'kg'],
    ['3.20 kg', '3.2', 'kg'],
    ['١3 kg', '3', 'kg'],
    ['-12.00 kg', '-12.00', 'USD'],
    ['12 kgs', '12', 'kg'],
    ['12 kg / s', '12', 'kg'],
    ['12', '12', 'kg']
  ]) {
    expect(make(source, selected, unit)).toBe(false)
  }
})
