import { describe, expect, it } from 'vitest'
import { formatCatalogCompanyName, formatExchangeCode, resolveWatchDisplay } from './watch-display'

describe('watch display formatting', () => {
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

    const nvda = {
      figi: 'BBG999999904',
      ticker: 'ZZ',
      name: 'Synthetic',
      exchCode: 'US',
      marketSector: 'Equity',
      securityType: 'Common Stock',
      compositeFIGI: null,
      shareClassFIGI: null,
      retrievedAt: '2026-01-01T00:00:00Z'
    }
    const noted = resolveWatchDisplay(
      { name: 'AI GPU Core', market: '', currency: 'USD', candidate: nvda },
      'en'
    )
    expect(noted.primaryName).toBe('Synthetic')
    expect(noted.exchange).toBe('US')
    expect(noted.currency).toBe('USD')
    expect(noted.note).toBe('AI GPU Core')
  })
})
