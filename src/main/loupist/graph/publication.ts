import { z } from 'zod'
import { id, time } from '../../../shared/rpc-contract/loupist-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

import { identity, resolution } from '../knowledge-boundary'
import type { LensInput } from '../lens/lens'

function decimal(max: bigint) {
  return z
    .string()
    .regex(/^[1-9][0-9]{0,19}$/)
    .refine((v) => v.length <= 20 && /^[0-9]+$/.test(v) && BigInt(v) <= max)
}

export const reference = lazyZodSchema(() =>
  z.strictObject({
    id,
    revision: decimal(18446744073709551615n)
  })
)
export const pin = lazyZodSchema(() =>
  resolution.shape.document.options[1].shape.pins.element.refine(
    ({ selection }) => selection.start < selection.end && selection.end <= 256 * 1024
  )
)
export const approval = lazyZodSchema(() => {
  const text = z
    .string()
    .min(1)
    .max(4096)
    .refine((v) => !!v.trim() && v.isWellFormed())
  const signed = decimal(9223372036854775807n)
  const counter = reference.shape.revision
  const digest = resolution.shape.fingerprint
  const head = z.strictObject({
    identity,
    scopeEpoch: signed,
    configRevision: signed,
    publication: counter,
    authority: counter
  })
  const scope = z.strictObject({
    viewer: text,
    host: z.literal('local'),
    kind: z.enum(['project', 'bot']),
    owner: text,
    workspace: text,
    instance: text.optional(),
    sessionId: text,
    view: z.enum(['world', 'lens'])
  })
  const display = z.strictObject({ selection: pin.shape.selection, selectedDigest: digest })
  const evidence = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('passage'), binding: digest, grantEpoch: signed }),
    z.strictObject({
      kind: z.literal('userDecimal'),
      binding: digest,
      grantEpoch: signed,
      stream: id,
      revision: signed,
      provenance: z.strictObject({
        origin: z.literal('user-entered'),
        unitBasis: z.literal('user-declared-literal'),
        measurement: text,
        unit: text
      })
    }),
    z.strictObject({ kind: z.literal('asset'), assetId: id, display }),
    z.strictObject({ kind: z.literal('observation'), stream: id, revision: signed, display })
  ])
  const citation = z.strictObject({ evidence, pin, source: text, object: text })
  const fact = z.strictObject({
    label: text,
    state: z.enum(['active', 'corrected']),
    citations: z.array(reference).min(1).max(16),
    author: text.optional(),
    validFrom: text.optional(),
    validUntil: text.optional(),
    publishedAt: text.optional(),
    recordedAt: text.optional()
  })
  const node = fact.extend({ group: z.strictObject({ id, label: text }).optional() })
  const edge = fact.extend({ from: reference, to: reference })
  const rows = <T extends z.ZodType>(value: T) =>
    z.array(z.strictObject({ key: reference, value: value.nullable() })).max(8192)
  return z.strictObject({
    schema: z.literal(1),
    profileId: text,
    scope,
    head,
    query: z.strictObject({
      seeds: z.array(reference).min(1).max(4096),
      hops: time.max(8),
      maxNodes: time.min(1).max(1024),
      maxEdges: time.max(8192)
    }),
    citations: rows(citation),
    nodes: rows(node),
    edges: rows(edge)
  })
})

export type Publication = z.infer<typeof approval>
export type Ref = z.infer<typeof reference>
export type LensDefinition = {
  generation: number
  snapshot: true
  input: LensInput
  adopted: { node: Ref; computation: string; when: 'supported' | 'contradicted' | 'unmet' }[]
}
export type Reviewed = Publication & { lens?: LensDefinition }
export function freeze<T>(data: T): T {
  if (data && typeof data === 'object' && !Object.isFrozen(data)) {
    Object.freeze(data)
    for (const child of Object.values(data)) {
      freeze(child)
    }
  }
  return data
}
