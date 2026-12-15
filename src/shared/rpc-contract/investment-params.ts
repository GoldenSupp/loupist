import { isValidWatchField } from '../watch-listing'
import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const InvestmentParams = lazyZodSchema(() => {
  const selector = z.string().min(1).max(4096)
  const text = z.string().trim().min(1).max(256).refine(isValidWatchField)
  const write = {
    selector,
    expectedRevision: z.int().nonnegative().optional(),
    requestId: z.uuid()
  }
  return z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('search'), query: text }),
    z.strictObject({ action: z.literal('list'), selector }),
    z.strictObject({
      action: z.literal('add'),
      ...write,
      name: text,
      market: text.optional(),
      currency: text.optional()
    }),
    z.strictObject({ action: z.literal('remove'), ...write, id: z.uuid() })
  ])
})
export type InvestmentRequest = z.infer<typeof InvestmentParams>
