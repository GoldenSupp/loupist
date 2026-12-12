import { expect, it } from 'vitest'
import { searchAssetCatalog } from './index'

it('keeps market records distinct when a ticker, name and share class all coincide', () => {
  for (const query of ['shop', 'Shopify Inc - Class A', 'BBG004DW5NC7']) {
    expect(searchAssetCatalog(query).map(({ exchCode, figi }) => [exchCode, figi])).toEqual([
      ['US', 'BBG008HBD923'],
      ['CN', 'BBG004DW5NB8']
    ])
  }
  expect(searchAssetCatalog('SHOP CN').map((row) => row.figi)).toEqual(['BBG004DW5NB8'])
})

it('preserves all three provider levels when finding a record via its composite', () => {
  expect(searchAssetCatalog('bbg000bj35f4')).toMatchObject([
    {
      ticker: '700',
      exchCode: 'HK',
      figi: 'BBG000BJ35N5',
      compositeFIGI: 'BBG000BJ35F4',
      shareClassFIGI: 'BBG001S8C4T6'
    }
  ])
})

it('keeps Korean common and preferred stock separate and preserves leading zeroes', () => {
  expect(
    searchAssetCatalog('삼성전자').map(({ ticker, securityType }) => [ticker, securityType])
  ).toEqual([
    ['005930', 'Common Stock'],
    ['005935', 'Preference']
  ])
  expect(searchAssetCatalog('삼성전자우')).toEqual(searchAssetCatalog('BBG000BG4Q36'))
  expect(searchAssetCatalog('5930')).toEqual([])
})

it('does not resolve a pair or a fund as an underlying coin', () => {
  expect(searchAssetCatalog('비트코인')).toMatchObject([
    { figi: 'KKG000000M81', ticker: 'BTC', exchCode: null, securityType: 'Crypto' }
  ])
  expect(searchAssetCatalog('BTC-KRW')).toEqual([])
  expect(searchAssetCatalog('BTCUSD')).toEqual([])
  expect(searchAssetCatalog('IBIT')).toMatchObject([{ ticker: 'IBIT', securityType: 'ETP' }])
})
