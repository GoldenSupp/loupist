import { z } from 'zod'
import { lazyZodSchema } from './schema/lazy-zod-schema'

export const notesCommand = lazyZodSchema(() => {
  const attempt = z.uuid()
  const grant = z.uuid()
  return z.discriminatedUnion('action', [
    z.strictObject({
      action: z.literal('open'),
      attempt,
      sessionId: z.string().min(1).max(256),
      workspaceId: z.string().startsWith('folder:').max(512),
      agent: z.string().min(1).max(96)
    }),
    z.strictObject({ action: z.literal('close'), attempt }),
    z.strictObject({
      action: z.literal('search'),
      attempt,
      grant,
      query: z.string().trim().min(1).max(120)
    }),
    z.strictObject({
      action: z.literal('read'),
      attempt,
      grant,
      name: z.string().min(1).max(240),
      line: z.number().int().positive()
    })
  ])
})
export const noteCitation = lazyZodSchema(() =>
  z.strictObject({
    source: z.uuid(),
    route: z.uuid(),
    path: z.string().min(1).max(240),
    line: z.number().int().positive(),
    endLine: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    observedAt: z.iso.datetime()
  })
)
export const noteSearch = lazyZodSchema(() =>
  z.strictObject({
    hits: z.array(noteCitation).max(8),
    searched: z.number().int().nonnegative(),
    limited: z.boolean()
  })
)
export const noteRead = lazyZodSchema(() =>
  z.strictObject({
    citation: noteCitation,
    excerpt: z.string().max(4096),
    limited: z.boolean()
  })
)
export type NotesCommand = z.infer<typeof notesCommand>
export type NotesResult =
  | { kind: 'ready'; grant: string; label: string }
  | ({ kind: 'search' } & z.infer<typeof noteSearch>)
  | ({ kind: 'read' } & z.infer<typeof noteRead>)
export type NotesDelivery = NotesResult & { requestId: string; deliveryId: string }
export type LocalNotesApi = {
  request(command: NotesCommand): Promise<NotesResult | null>
  onEnd(listener: (attempt: string) => void): () => void
}
