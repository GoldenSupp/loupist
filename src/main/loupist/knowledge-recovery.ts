import { KnowledgeFailure, receipt, snapshot } from './knowledge-boundary'
import type { KnowledgeNative } from './knowledge-host'

// An Apply can advance storage before either the ledger update or recipient delivery succeeds.
export function watchRecovery(
  native: KnowledgeNative,
  base: number,
  retire: () => void
): KnowledgeNative {
  return {
    ...native,
    call(actor, request) {
      let value: unknown
      try {
        value = native.call(actor, request)
      } catch (error) {
        if (
          request.action === 'apply' &&
          request.base >= base &&
          error instanceof KnowledgeFailure &&
          error.message === 'unavailable'
        ) {
          retire()
        }
        throw error
      }
      if (request.action === 'apply' || request.action === 'receipt') {
        const result = receipt.safeParse(value)
        if (
          result.success
            ? result.data.revision > base
            : request.action === 'apply' && request.base >= base
        ) {
          retire()
        }
      } else if (request.action === 'inspect') {
        const head = snapshot.safeParse(value)
        if (head.success && head.data.revision > base) {
          retire()
        }
      }
      return value
    }
  }
}
