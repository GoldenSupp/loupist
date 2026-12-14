import { expect, it } from 'vitest'
import { searchAssetCatalog } from './index'

it('keeps private listings separate across markets and preserves zeroes and normalized names', () => {
  const row = {
    figi: 'BBG999999904',
    ticker: '000ZZ',
    name: '가상',
    exchCode: 'XX',
    marketSector: 'Equity',
    securityType: 'Common Stock',
    compositeFIGI: null,
    shareClassFIGI: 'BBG999999913',
    retrievedAt: '2026-01-01T00:00:00Z'
  }
  const rows = [row, { ...row, figi: 'BBG999999922', exchCode: 'YY' }]
  expect(searchAssetCatalog('000ZZ XX', 10, rows)).toEqual([row])
  expect(searchAssetCatalog('가상'.normalize('NFD'), 10, rows)).toEqual(rows)
  expect(searchAssetCatalog('BBG999999913', 10, rows)).toEqual(rows)
  expect(searchAssetCatalog('000ZZ')).toEqual([])
})
