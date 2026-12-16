import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

export const graphScope = lazyZodSchema(() => {
  const text = z
    .string()
    .min(1)
    .max(4096)
    .refine((v) => !!v.trim() && v.isWellFormed())
  return z.strictObject({
    viewer: text,
    host: z.literal('local'),
    kind: z.enum(['project', 'bot']),
    owner: text,
    workspace: text,
    instance: text.optional(),
    sessionId: text,
    view: z.literal('world')
  })
})
export type GraphDestination = z.infer<typeof graphScope>

export function freeze<T>(data: T): T {
  if (data && typeof data === 'object' && !Object.isFrozen(data)) {
    Object.freeze(data)
    for (const child of Object.values(data)) {
      freeze(child)
    }
  }
  return data
}
