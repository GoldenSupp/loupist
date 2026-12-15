import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { id, time } from '../../../shared/rpc-contract/loupist-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key, requireThat } from '../contract'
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
type Change = { key: Ref; value: unknown }

export function freeze<T>(data: T): T {
  if (data && typeof data === 'object' && !Object.isFrozen(data)) {
    Object.freeze(data)
    for (const child of Object.values(data)) {
      freeze(child)
    }
  }
  return data
}

function advance(before: Change[], next: Change[]) {
  const heads = new Map(next.map((row) => [row.key.id, row]))
  requireThat(heads.size === next.length, 'conflict')
  for (const prior of before) {
    const row = heads.get(prior.key.id)
    requireThat(
      row && (BigInt(row.key.revision) > BigInt(prior.key.revision) || same(row, prior)),
      'conflict'
    )
  }
}

export function matchesScope({ scope, head: { identity: actor } }: Publication) {
  const project = actor.ownerKind === 'project'
  const { principal } = actor
  return (
    actor.actor === 'user' &&
    (scope.kind === 'project') === project &&
    scope.owner ===
      (project ? JSON.stringify(['project', principal.projectId]) : principal.projectId) &&
    scope.workspace === principal.workspaceId &&
    scope.sessionId === actor.sessionId &&
    actor.storeWorkspaceId === key('knowledge.workspace', scope.workspace, scope.instance)
  )
}

export type Edition = { data: Reviewed; revision: string; signal: AbortSignal }

// A complete head set is required on each review, including explicit tombstones.
export function createPublicationJournal(approve: (candidate: Reviewed) => boolean) {
  const history: Reviewed[] = []
  let total = 0
  let live: Edition | undefined
  let controller: AbortController | undefined
  let publishing = false
  function withdraw() {
    const previous = controller
    controller = undefined
    live = undefined
    previous?.abort()
  }
  function publish(candidate: Reviewed) {
    requireThat(!publishing, 'conflict')
    publishing = true
    try {
      const { lens, ...input } = structuredClone(candidate)
      const bytes = Buffer.byteLength(JSON.stringify(candidate))
      requireThat(
        bytes <= 2_097_152 && total + bytes <= 16_777_216 && history.length < 1024,
        'unsupported'
      )
      const data = freeze({ ...approval.parse(input), ...(lens ? { lens } : {}) })
      requireThat(
        matchesScope(data) &&
          (data.scope.view === 'lens'
            ? lens &&
              lens.snapshot === true &&
              Number.isSafeInteger(lens.generation) &&
              lens.generation > 0 &&
              lens.input.head.schema === 1 &&
              same(lens.input.head.scope, data.head.identity) &&
              String(lens.input.head.publishedRevision) === data.head.publication
            : lens === undefined),
        'denied'
      )
      const previous = history.at(-1)
      const { head } = data
      if (previous) {
        requireThat(
          same(previous.scope, data.scope) &&
            previous.profileId === data.profileId &&
            same(previous.head.identity, head.identity) &&
            BigInt(head.authority) > BigInt(previous.head.authority) &&
            BigInt(head.publication) > BigInt(previous.head.publication) &&
            BigInt(head.configRevision) >= BigInt(previous.head.configRevision) &&
            BigInt(head.scopeEpoch) >= BigInt(previous.head.scopeEpoch),
          'stale'
        )
        const earlier = previous.lens?.input
        if (earlier) {
          requireThat(
            lens &&
              previous.lens &&
              (lens.generation > previous.lens.generation ||
                (lens.generation === previous.lens.generation &&
                  lens.input.head.seq > earlier.head.seq)) &&
              (lens.input.head.definitionRevision > earlier.head.definitionRevision ||
                (lens.input.head.definitionRevision === earlier.head.definitionRevision &&
                  lens.input.head.fingerprint === earlier.head.fingerprint &&
                  same(lens.input.computations, earlier.computations))),
            'stale'
          )
        }
      }
      for (const group of ['citations', 'nodes', 'edges'] as const) {
        advance(previous?.[group] ?? [], data[group])
      }
      requireThat(approve(data) === true, 'denied')
      withdraw()
      total += bytes
      history.push(data)
      controller = new AbortController()
      live = Object.freeze({ data, revision: randomUUID(), signal: controller.signal })
    } finally {
      publishing = false
    }
  }
  return { publish, withdraw, current: () => live, history: () => history.slice() }
}
