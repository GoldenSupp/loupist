import { describe, expect, it } from 'vitest'
import { searchAssetCatalog } from '../../../../shared/asset-catalog'
import {
  formatCatalogCompanyName,
  formatExchangeCode,
  isRawFigi,
  resolveWatchDisplay
} from './watch-display'

describe('watch display formatting', () => {
  it('resolves a CLI-added raw FIGI entry to localized company name, ticker, and exchange', () => {
    const [samsung] = searchAssetCatalog('BBG000BCY2S8')
    expect(samsung).toBeDefined()

    const koDisplay = resolveWatchDisplay(
      { name: 'BBG000BCY2S8', market: '', currency: '', candidate: samsung },
      'ko'
    )
    expect(koDisplay).toEqual({
      primaryName: '삼성전자',
      ticker: '005930',
      exchange: 'KRX',
      currency: '',
      figi: 'BBG000BCY2S8',
      note: '',
      chartSymbol: '005930'
    })
    expect(isRawFigi(koDisplay.primaryName)).toBe(false)

    const enDisplay = resolveWatchDisplay(
      { name: 'BBG000BCY2S8', market: '', currency: '', candidate: samsung },
      'en'
    )
    expect(enDisplay.primaryName).toBe('Samsung Electronics')
    expect(enDisplay.ticker).toBe('005930')
    expect(enDisplay.exchange).toBe('KRX')
    expect(enDisplay.note).toBe('')
  })

  it('omits empty market and currency on custom unlisted entries without placeholders', () => {
    const custom = resolveWatchDisplay({ name: '리노공업', market: '', currency: '' }, 'ko')
    expect(custom).toEqual({
      primaryName: '리노공업',
      ticker: '',
      exchange: '',
      currency: '',
      figi: '',
      note: '',
      chartSymbol: '리노공업'
    })
  })

  it('formats catalog names and exchanges cleanly while preserving custom notes', () => {
    expect(formatCatalogCompanyName('SK HYNIX INC')).toBe('SK Hynix')
    expect(formatCatalogCompanyName('TAIWAN SEMICONDUCTOR-SP ADR')).toBe(
      'Taiwan Semiconductor (ADR)'
    )
    expect(formatExchangeCode('KS')).toBe('KRX')

    const [nvda] = searchAssetCatalog('NVDA')
    const noted = resolveWatchDisplay(
      { name: 'AI GPU Core', market: '', currency: 'USD', candidate: nvda },
      'en'
    )
    expect(noted.primaryName).toBe('NVIDIA')
    expect(noted.exchange).toBe('US')
    expect(noted.currency).toBe('USD')
    expect(noted.note).toBe('AI GPU Core')
  })
})
