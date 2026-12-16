import { worldSourceUrl } from '../../../shared/loupist/public-source-url'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { label, source, exactPassage } from './fields'

export const editSchema = lazyZodSchema(() => {
  const requestId = z.uuidv4()
  const revisionId = z.string().regex(/^[a-f0-9]{64}$/)
  return z.discriminatedUnion('op', [
    z
      .strictObject({
        op: z.literal('save'),
        requestId,
        previousRevisionId: revisionId.optional(),
        reviewed: z.literal(true),
        available: z.boolean(),
        source,
        start: z.int().nonnegative(),
        end: z.int().positive(),
        title: label,
        url: worldSourceUrl.optional(),
        from: label,
        relation: label,
        to: label
      })
      .refine(exactPassage, {
        error: 'Select a nonempty original passage using UTF-16 offsets (end exclusive).',
        abort: true
      }),
    z.strictObject({ op: z.literal('remove'), requestId, revisionId })
  ])
})
