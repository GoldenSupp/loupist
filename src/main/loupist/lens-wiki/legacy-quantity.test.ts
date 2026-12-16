import { expect, test } from 'vitest'
import { reviewedQuantity } from './legacy-quantity'

test('a decimal reading cannot borrow a sign, digits or unit from outside its declared quantity', () => {
  const make = (source: string, selected: string, unit: string) => {
    const start = source.lastIndexOf(selected)
    return reviewedQuantity(source, start, start + selected.length, unit)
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
