import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { AuthorCommand, AuthorResult, JournalOperation } from './operation'
import { KnowledgeFailure } from '../knowledge-boundary'
import { requireThat } from '../contract'

export const completedImport = lazyZodSchema(() =>
  z.strictObject({
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    generation: z.int().positive(),
    seq: z.int().nonnegative(),
    stamp: z.string().regex(/^\d+\.\d+$/)
  })
)
export type Manifest = z.infer<typeof completedImport>

export function journalManifest(
  journal: (operation: JournalOperation) => unknown,
  value: Exclude<AuthorCommand, { purpose: 'processing' }>,
  config: { scopeEpoch: string; configRevision: string }
): AuthorResult | Manifest | null {
  const manifest = journal({ kind: 'manifest' })
  if (manifest === null && value.passive) {
    throw new KnowledgeFailure('setup-required')
  }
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
  if (manifest && typeof manifest === 'object' && 'review' in manifest) {
    throw new KnowledgeFailure('setup-required')
  }
  return manifest === null ? null : completedImport.parse(manifest)
}
