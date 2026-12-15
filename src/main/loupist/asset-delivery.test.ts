import { expect, it } from 'vitest'
import { createAssetDeliveries } from './asset-delivery'

const list = {
  action: 'list' as const,
  grantId: 'same-grant',
  entries: [],
  objectRef: { kind: 'watchlist' as const, id: 'scope' },
  revision: 0,
  cursor: 0,
  requestId: 'read'
}

it('consumes a delivery on withdrawal even if authority later returns', () => {
  let owner = true
  const deliveries = createAssetDeliveries(() => owner)
  const { requestId, deliveryId } = deliveries.issue('read', list, false)
  owner = false
  expect(deliveries.verify(requestId, deliveryId)).toBeNull()
  owner = true
  expect(deliveries.verify(requestId, deliveryId)).toBeNull()
})

it('admits only the latest exact response once, independently of overlapping search', () => {
  const deliveries = createAssetDeliveries(() => true)
  const first = deliveries.issue('read', list, false)
  const second = deliveries.issue('save', list, false)
  const search = deliveries.issue(
    'search',
    { action: 'matches', grantId: list.grantId, matches: [] },
    true
  )
  expect(deliveries.verify(first.requestId, first.deliveryId)).toBeNull()
  expect(deliveries.verify(first.requestId, second.deliveryId)).toBeNull()
  expect(deliveries.verify(second.requestId, search.deliveryId)).toBeNull()
  expect(deliveries.verify(search.requestId, search.deliveryId)).toBe(search.deliveryId)
  expect(deliveries.verify(second.requestId, second.deliveryId)).toBe(second.deliveryId)
  expect(deliveries.verify(second.requestId, second.deliveryId)).toBeNull()
})
