import type { AuthorCommand, AuthorResult, JournalOperation } from './operation'
import { KnowledgeFailure } from '../knowledge-boundary'
import { requireThat } from '../contract'

export function journalManifest(
  journal: (operation: JournalOperation) => unknown,
  value: Exclude<AuthorCommand, { purpose: 'processing' }>,
  config: { scopeEpoch: string; configRevision: string }
): AuthorResult | string | null {
  const manifest = journal({ kind: 'manifest' })
  const transition = value.purpose === 'editor' && value.transition
  if (transition && transition !== 'inspect') {
    requireThat(!value.edit && !value.structured && !value.review, 'denied')
    journal({ kind: 'transition', review: transition.review })
    return { revisions: [] }
  }
  if (transition === 'inspect') {
    return {
      revisions: [],
      transition:
        manifest &&
        typeof manifest === 'object' &&
        'review' in manifest &&
        typeof manifest.review === 'string' &&
        'seq' in manifest &&
        typeof manifest.seq === 'number'
          ? { ...config, review: manifest.review, seq: manifest.seq }
          : undefined
    }
  }
  if (manifest && typeof manifest === 'object') {
    throw new KnowledgeFailure('setup-required')
  }
  requireThat(manifest === null || typeof manifest === 'string', 'invalid')
  return manifest
}
