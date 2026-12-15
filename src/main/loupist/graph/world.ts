import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { requireThat } from '../contract'
import type { Identity } from '../knowledge-boundary'
import { approval, pin, reference, type Publication } from './publication'

export type GraphGrant = Pick<Publication, 'head' | 'scope' | 'profileId'> & {
  enrolled: boolean
  canRead: boolean
  canResolve: boolean
}

export function command(data: Publication, grant: GraphGrant) {
  const { head, query } = data
  requireThat(
    grant.enrolled === true &&
      grant.canRead === true &&
      grant.canResolve === true &&
      grant.profileId === data.profileId &&
      same(grant.scope, data.scope) &&
      same(grant.head, head),
    'denied'
  )
  const citations = data.citations.map(({ key, value }) => {
    if (!value) {
      return { key, value: null }
    }
    const { evidence, pin } = value
    if (evidence.kind === 'userDecimal') {
      requireThat(data.scope.view === 'lens', 'denied')
      const { binding, grantEpoch } = evidence
      return { key, value: { kind: 'passage' as const, pin: { ...pin, binding, grantEpoch } } }
    }
    if (evidence.kind !== 'passage') {
      const { kind } = evidence
      return {
        key,
        value:
          kind === 'asset'
            ? { kind, assetId: evidence.assetId }
            : { kind, stream: evidence.stream, revision: evidence.revision }
      }
    }
    const { kind, binding, grantEpoch } = evidence
    return { key, value: { kind, pin: { ...pin, binding, grantEpoch } } }
  })
  const nodes = data.nodes.map(({ key, value }) => ({
    key,
    value: value && { label: value.label, citations: value.citations }
  }))
  const edges = data.edges.map(({ key, value }) => ({
    key,
    value: value && {
      label: value.label,
      citations: value.citations,
      from: value.from,
      to: value.to
    }
  }))
  return {
    op: 'world' as const,
    version: 1 as const,
    current: approval.shape.head.parse(grant.head),
    enrolled: grant.enrolled,
    canRead: grant.canRead,
    canResolve: grant.canResolve,
    input: { head, citations, nodes, edges },
    query
  }
}
export type WorldCommand = ReturnType<typeof command>

const response = lazyZodSchema(() => {
  const { scopeEpoch, configRevision, publication, authority } = approval.shape.head.shape
  const fact = z.strictObject({
    key: reference,
    label: z.string().min(1).max(4096),
    citations: z.array(reference).min(1).max(16)
  })
  return z.strictObject({
    schema: z.literal(1),
    scopeEpoch,
    configRevision,
    publication,
    authority,
    nodes: z
      .array(fact.extend({ score: z.number().nonnegative(), hops: z.int().min(0).max(8) }))
      .max(1024),
    edges: z.array(fact.extend({ from: reference, to: reference })).max(8192),
    citations: z
      .array(z.strictObject({ key: reference, pin, selected: z.string().min(1).max(262144) }))
      .max(128),
    truncated: z.boolean()
  })
})
export type WorldResult = z.infer<typeof response>

export function refKey(ref: { id: string; revision: string | number }) {
  return JSON.stringify([ref.id, String(ref.revision)])
}

export function readWorld(
  query: WorldCommand,
  revoked: Int32Array,
  current: () => Identity | false,
  read: (command: WorldCommand, revoked: Int32Array) => unknown
) {
  function check() {
    requireThat(
      query.op === 'world' &&
        query.version === 1 &&
        query.enrolled === true &&
        query.canRead === true &&
        query.canResolve === true &&
        same(current(), query.current.identity) &&
        same(query.input.head, query.current) &&
        Atomics.load(revoked, 0) === 0,
      'denied'
    )
  }
  check()
  const result = response.parse(read(query, revoked))
  check()
  const { scopeEpoch, configRevision, publication, authority } = query.current
  requireThat(
    result.scopeEpoch === scopeEpoch &&
      result.configRevision === configRevision &&
      result.publication === publication &&
      result.authority === authority &&
      result.nodes.length <= query.query.maxNodes &&
      result.edges.length <= query.query.maxEdges &&
      result.citations.reduce((n, c) => n + Buffer.byteLength(c.selected), 0) <= 1048576,
    'stale'
  )
  return result
}
