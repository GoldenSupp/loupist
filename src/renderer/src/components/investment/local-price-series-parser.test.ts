import { expect, it } from 'vitest'
import { parseLocalPriceSeries } from './local-price-series-parser'

it('keeps quoted numbers inside their own CSV column and rejects ambiguous prices', () => {
  const parse = (text: string) => parseLocalPriceSeries('삼성.csv', text)
  expect(parse('date,label,close\r\n2026-01-01,"ABC,12,""Inc""\nLtd",234.50')).toMatchObject({
    ok: true,
    bars: [{ timestamp: 1767225600000, close: 234.5 }]
  })
  expect(parse('date,label,close\n2026-01-01,ABC,12,234.50').ok).toBe(false)
  expect(parse('date,CLOSE,close\n2026-01-01,12,234.50').ok).toBe(false)
})
