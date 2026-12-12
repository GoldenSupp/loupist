import { createHash } from 'node:crypto'
import { z } from 'zod'
import { exactDecimal } from '../../../shared/lens-perspective'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { requireThat } from '../contract'
import type { Publication } from './publication'

type Citation = NonNullable<Publication['citations'][number]['value']>

const asset = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    kind: z.unknown(),
    names: z.array(z.string()).max(64),
    identifiers: z.array(z.unknown()).max(64)
  })
)
const observation = lazyZodSchema(() => {
  const label = z.string().trim().min(1)
  return z.strictObject({
    version: z.literal(1),
    complete: z.literal(true),
    measurement: z.strictObject({
      assetId: z.string().regex(/^[a-f0-9]{32}$/),
      metric: label,
      startUs: z.int(),
      endUs: z.int(),
      basis: label,
      measurementScope: label,
      unit: label,
      denomination: z.union([
        z.literal('nonMonetary'),
        z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/) })
      ])
    }),
    value: z.strictObject({
      value: z
        .string()
        .max(130)
        .regex(/^-?\d+(?:\.\d+)?$/),
      scale: z.int().min(0).max(128)
    })
  })
})

// A typed original is the entire private JSON record. Its reviewed public range is independent.
export function excerpt({ evidence, pin, object }: Citation, selected: string) {
  if (evidence.kind === 'userDecimal') {
    const { measurement, unit } = evidence.provenance
    requireThat(exactDecimal(selected) && object === `${measurement} · ${unit}`, 'denied')
    return { selection: pin.selection, text: selected }
  }
  if (evidence.kind === 'passage') {
    return { selection: pin.selection, text: selected }
  }
  const { selection, selectedDigest } = evidence.display
  const { start, end } = selection
  requireThat(start >= pin.selection.start && start < end && end <= pin.selection.end, 'denied')
  const range = Buffer.from(selected).subarray(
    start - pin.selection.start,
    end - pin.selection.start
  )
  const text = range.toString('utf8')
  requireThat(
    text.trim() &&
      Buffer.from(text).equals(range) &&
      createHash('sha256').update(range).digest('hex') === selectedDigest,
    'denied'
  )
  const original: unknown = JSON.parse(selected)
  if (evidence.kind === 'asset') {
    requireThat(asset.parse(original).names.includes(text), 'denied')
  } else {
    const { measurement, value } = observation.parse(original)
    const fraction = value.value.split('.')[1] ?? ''
    requireThat(
      value.value === text &&
        fraction.length === value.scale &&
        text.replace(/[-.]/g, '').length <= 128 &&
        measurement.startUs < measurement.endUs,
      'denied'
    )
  }
  return { selection, text }
}
