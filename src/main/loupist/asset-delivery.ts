import { randomUUID } from 'node:crypto'
import type { AssetDelivery, AssetReply } from '../../shared/desktop-assets'

export function createAssetDeliveries(current: () => boolean) {
  // Search and list updates can overlap. Never retain the rows or tokens here.
  const pending = new Map<'search' | 'list', Omit<AssetDelivery, 'reply'>>()

  function issue(requestId: string, reply: AssetReply, search: boolean): AssetDelivery {
    const receipt = { requestId, deliveryId: randomUUID() }
    pending.set(search ? 'search' : 'list', receipt)
    return { ...receipt, reply }
  }

  function verify(requestId: unknown, deliveryId: unknown) {
    for (const [key, receipt] of pending) {
      if (requestId === receipt.requestId && deliveryId === receipt.deliveryId) {
        pending.delete(key)
        return current() ? receipt.deliveryId : null
      }
    }
    return null
  }

  return { issue, verify }
}
