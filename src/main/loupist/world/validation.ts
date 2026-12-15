import { z } from 'zod'
import { exactDecimal, parseComparison, reviewedQuantity } from '../../../shared/lens-perspective'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { label, source, exactPassage } from './fields'

const quantityGuidance =
  'Select the complete signed decimal using UTF-16 offsets (end exclusive). Keep the exact unit immediately after it in the original passage, outside the selection.'

export const storedEditSchema = lazyZodSchema(() => {
  const requestId = z.uuidv4()
  const revisionId = z.string().regex(/^[a-f0-9]{64}$/)
  const comparison = z
    .string()
    .max(131)
    .refine((value) => !!parseComparison(value))
  const lens = z
    .strictObject({
      measurement: label,
      unit: label,
      support: comparison,
      counter: comparison.optional(),
      requires: z
        .array(revisionId)
        .max(15)
        .refine((ids) => new Set(ids).size === ids.length),
      when: z.enum(['supported', 'unmet', 'contradicted'])
    })
    .refine((value) => value.when !== 'contradicted' || !!value.counter)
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
        from: label,
        relation: label,
        to: label,
        lens: lens.optional()
      })
      .refine(exactPassage, {
        error: 'Select a nonempty original passage using UTF-16 offsets (end exclusive).',
        abort: true
      })
      .refine(
        ({ source, start, end, lens }) =>
          !lens ||
          (exactDecimal(source.slice(start, end)) &&
            !/[\d.+−-]$|\d(?:[eE][+-]?|[,_'])$/.test(source.slice(0, start)) &&
            !/^[\d.]|^[eE][+-]?\d|^[,_']\d/.test(source.slice(end))),
        { error: quantityGuidance, abort: true }
      ),
    z.strictObject({ op: z.literal('remove'), requestId, revisionId })
  ])
})

export const editSchema = lazyZodSchema(() =>
  storedEditSchema.refine(
    (edit) =>
      edit.op !== 'save' ||
      !edit.lens ||
      reviewedQuantity(edit.source, edit.start, edit.end, edit.lens.unit),
    quantityGuidance
  )
)
