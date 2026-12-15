import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { WORLD_LABEL_BYTES, WORLD_SOURCE_BYTES } from '../../../shared/world-editor'

export const label = lazyZodSchema(() =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        value.length <= WORLD_LABEL_BYTES &&
        value === value.trim() &&
        value.isWellFormed() &&
        !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
        Buffer.byteLength(value) <= WORLD_LABEL_BYTES,
      `Keep the title and each label on one trimmed line of 1–${WORLD_LABEL_BYTES} UTF-8 bytes. Use a short source title and cite long URLs in the reply.`
    )
)
export const labels = lazyZodSchema(() =>
  z.strictObject({ from: label, relation: label, to: label })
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
