import { expect, it } from 'vitest'
import { connectorFailureSentence } from './connector-failure-copy'

it('formats a nearby reset in the host zone and a distant one with its day, falling back to UTC', () => {
  const now = Date.UTC(2026, 11, 15, 12, 0)
  const hour = 3_600_000
  expect(
    connectorFailureSentence(
      {
        category: 'usage_limit',
        usageLimit: { window: 'fiveHour', resetsAt: now + 2 * hour },
        timeZone: 'America/New_York'
      },
      {},
      now
    )
  ).toContain('9:00 AM EST')
  expect(
    connectorFailureSentence(
      {
        category: 'usage_limit',
        usageLimit: { window: 'weekly', resetsAt: now + 72 * hour },
        timeZone: 'Not/AZone'
      },
      {},
      now
    )
  ).toContain('Fri 12:00 PM UTC')
})
