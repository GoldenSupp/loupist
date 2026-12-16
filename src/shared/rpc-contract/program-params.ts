import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const fields = () => {
  const text = z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((s) => !/[\p{Cc}\p{Cf}]/u.test(s))
  return z.strictObject({
    name: text.max(100),
    kind: z.enum(['daemon', 'scheduled']),
    mode: z.enum(['paper', 'live', 'data', 'research']).optional(),
    command: text,
    args: z
      .array(
        z
          .string()
          .max(4096)
          .refine((s) => !/[\p{Cf}\0]/u.test(s))
      )
      .max(64)
      .refine((args) => JSON.stringify(args).length <= 16384),
    cwd: text,
    schedule: text.max(128).optional(),
    targets: z
      .array(
        z.discriminatedUnion('kind', [
          z.strictObject({
            kind: z.literal('chart'),
            id: text.max(120).refine((id) => id !== '__empty__')
          }),
          z.strictObject({
            kind: z.literal('portfolio'),
            id: text.regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/)
          })
        ])
      )
      .max(32)
      .refine((rows) => new Set(rows.map((row) => JSON.stringify(row))).size === rows.length)
      .optional()
  })
}
const selector = () => z.string().min(1).max(4096)
export const ProgramParams = lazyZodSchema(() => {
  const base = { selector: selector() }
  const id = z.uuid()
  return z.discriminatedUnion('program', [
    z.strictObject({ ...base, program: z.literal('list') }),
    z.strictObject({ ...base, program: z.enum(['show', 'logs']), id }),
    z.strictObject({ ...base, program: z.literal('remove'), id, expectedRevision: z.uuid() }),
    z.strictObject({ ...base, program: z.literal('register'), definition: fields() }),
    z.strictObject({
      ...base,
      program: z.literal('edit'),
      id,
      expectedRevision: z.uuid(),
      changes: fields().partial()
    })
  ])
})
export const DesktopProgramControl = lazyZodSchema(() =>
  z.strictObject({
    selector: selector(),
    program: z.enum(['start', 'restart', 'run', 'stop', 'enable-auto-start', 'disable-auto-start']),
    id: z.uuid(),
    revision: z.uuid()
  })
)
export type ProgramRequest = z.infer<typeof ProgramParams>
export type ProgramControl = z.infer<typeof DesktopProgramControl>
export type Definition = z.infer<ReturnType<typeof fields>>
export type ProgramRun = {
  started: number
  ended?: number
  exitCode?: number | null
  signal?: string | null
  log: string
}
export type Program = Definition & {
  id: string
  revision: string
  file?: string
  mutable?: boolean
  autoStart?: boolean
  canAutoStart?: boolean
  status: 'stopped' | 'running' | 'waiting' | 'modified' | 'error'
  next?: number
  last?: ProgramRun
}
