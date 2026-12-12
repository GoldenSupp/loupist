import { z } from 'zod'
import { validFieldLabel } from '../../../shared/portfolio/desktop'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { WORLD_LABEL_BYTES, WORLD_SOURCE_BYTES } from '../../../shared/world-editor'

export const label = lazyZodSchema(() =>
  z
    .string()
    .max(WORLD_LABEL_BYTES)
    .refine((value) => validFieldLabel(value) && Buffer.byteLength(value) <= WORLD_LABEL_BYTES)
)
export const source = lazyZodSchema(() =>
  z
    .string()
    .max(WORLD_SOURCE_BYTES)
    .refine(
      (value) =>
        value.isWellFormed() &&
        Buffer.byteLength(value) <= WORLD_SOURCE_BYTES &&
        !/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\r\n\t]/g, ''))
    )
)
export function exactPassage({
  source: text,
  start,
  end
}: {
  source: string
  start: number
  end: number
}) {
  const selected = text.slice(start, end)
  return start < end && end <= text.length && !!selected.trim() && selected.isWellFormed()
}
