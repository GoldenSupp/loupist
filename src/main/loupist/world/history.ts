import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { WorldEdit, WorldRevision } from '../../../shared/world-editor'
import { key, requireThat } from '../contract'
import { approval, pin, type Reviewed } from '../graph/publication'
import { proposalTrace, describeProposal, sourceRevision, type Trace } from './proposal'
import type { AuthorTurn, PassagePin } from './operation'
import { decimalOrigin, lensPublication, checkParents } from './perspective'
import { storedEditSchema } from './validation'

export const header = lazyZodSchema(() =>
  approval.shape.head.pick({ scopeEpoch: true, configRevision: true })
)
export const captured = lazyZodSchema(() =>
  header.extend({
    pin: pin.safeExtend({
      binding: z.string().regex(/^[a-f0-9]{64}$/),
      grantEpoch: header.shape.scopeEpoch
    })
  })
)

type Head = z.infer<typeof header>
type Save = Extract<WorldEdit, { op: 'save' }>
export type Reservation = { requestId: string; fingerprint: string }
export type Change = z.infer<typeof format>['changes'][number]

const format = lazyZodSchema(() => {
  const hash = z.string().regex(/^[a-f0-9]{64}$/)
  return z.strictObject({
    schema: z.literal(1),
    destination: hash,
    config: header,
    pending: z.array(z.strictObject({ requestId: z.uuidv4(), fingerprint: hash })).max(64),
    changes: z
      .array(
        z.strictObject({
          author: hash,
          recordedAt: z.iso.datetime(),
          edit: storedEditSchema,
          pin: captured.shape.pin.optional(),
          provenance: z
            .strictObject({
              origin: z.literal(decimalOrigin.origin),
              unitBasis: z.literal(decimalOrigin.unitBasis)
            })
            .optional(),
          importDigest: hash.optional(),
          trace: proposalTrace.optional()
        })
      )
      .max(128),
    checksum: hash
  })
})

export const journalPage = lazyZodSchema(() =>
  z
    .strictObject({
      generation: z.int().positive(),
      seq: z.int().nonnegative(),
      sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
      changes: format.shape.changes.max(16),
      pending: format.shape.pending,
      origins: z
        .array(z.array(z.enum(['clean', 'third_party_text', 'custom_connection'])).min(1))
        .max(16)
    })
    .nullable()
)

const payload = lazyZodSchema(() => format.omit({ checksum: true }))

function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

export function encode(
  destination: string,
  config: Head,
  changes: Change[],
  pending: Reservation[]
) {
  const body = payload.parse({ schema: 1, destination, config, pending, changes })
  return Buffer.from(JSON.stringify({ ...body, checksum: digest(JSON.stringify(body)) }))
}

export function decode(
  bytes: Buffer | undefined,
  destination: string,
  config: Head
): { changes: Change[]; pending: Reservation[] } {
  if (!bytes) {
    return { changes: [], pending: [] }
  }
  const stored = format.parse(JSON.parse(bytes.toString('utf8')))
  requireThat(
    stored.destination === destination &&
      same(stored.config, config) &&
      bytes.equals(encode(destination, config, stored.changes, stored.pending)),
    'unsupported'
  )
  const ids = new Set(stored.pending.map(({ requestId }) => requestId))
  requireThat(
    ids.size === stored.pending.length &&
      !stored.changes.some(({ edit }) => ids.has(edit.requestId)) &&
      (stored.changes.length || stored.pending.length),
    'invalid'
  )
  return stored
}

export function evidence(destination: string, edit: Save, trace?: Trace) {
  const { source, start, end } = edit
  const revision = trace
    ? key('world.reviewed.revision', destination, edit, trace)
    : key('world.revision', destination, edit)
  const sourceId = key('world.source', revision)
  const selection = {
    start: Buffer.byteLength(source.slice(0, start)),
    end: Buffer.byteLength(source.slice(0, end))
  }
  return {
    object: { sourceId, objectId: key('world.object', revision), revision, representation: 'text' },
    routeId: ['world', sourceId, selection.start, selection.end].join('.'),
    selection,
    digest: digest(source),
    selectedDigest: digest(source.slice(start, end))
  }
}

export type RecordHead = {
  root: string
  revision: WorldRevision
  pin: PassagePin
  importDigest?: string
  provenance?: typeof decimalOrigin
}
export type Visible = { seq: number; row?: RecordHead }

export function replay(
  destination: string,
  author: string,
  changes: Change[],
  view: 'world' | 'lens' = 'world'
) {
  const records = new Map<string, RecordHead>()
  const latest = new Map<string, RecordHead>()
  const visible = new Map<string, Visible>()
  const receipts = new Map<
    string,
    { edit: WorldEdit; revisionId: string; proposalId?: string; importDigest?: string }
  >()
  const proposals = new Set<string>()
  const runs = new Set<string>()
  let generation = 0

  function check(edit: WorldEdit, historical = false) {
    requireThat(!receipts.has(edit.requestId), 'conflict')
    if (edit.op === 'remove') {
      const current = records.get(edit.revisionId)
      requireThat(current?.revision.available, 'stale')
      return current.root
    }
    requireThat((view === 'lens') === !!edit.lens, 'denied')
    if (edit.lens) {
      checkParents(edit.lens.requires, records, edit.previousRevisionId, historical)
    }
    if (edit.previousRevisionId) {
      const prior = records.get(edit.previousRevisionId)
      requireThat(prior?.revision.current, 'stale')
      return prior.root
    }
    return key('world.lineage', destination, edit.requestId)
  }

  function checkTrace(trace: Trace, edit: Save) {
    requireThat(
      view === 'world' &&
        trace.sourceRevision === sourceRevision(edit) &&
        !proposals.has(trace.proposalId) &&
        !runs.has(trace.runId),
      'invalid'
    )
  }

  function apply(change: Change, seq: number) {
    const { edit, pin, recordedAt, trace, importDigest } = change
    const root = check(edit, true)
    requireThat(!change.provenance || (edit.op === 'save' && edit.lens), 'invalid')
    requireThat(change.author === author, 'denied')
    const included = visible.get(root)?.row
    if (edit.op === 'remove') {
      requireThat(!pin && !trace && included, 'invalid')
      included.revision.available = false
      visible.set(root, { seq })
      generation = seq
      receipts.set(edit.requestId, { edit, revisionId: edit.revisionId })
      return
    }
    if (trace) {
      checkTrace(trace, edit)
      proposals.add(trace.proposalId)
      runs.add(trace.runId)
    }
    requireThat(pin, 'invalid')
    const { binding, grantEpoch, ...projection } = pin
    requireThat(
      binding && grantEpoch && same(projection, evidence(destination, edit, trace)),
      'invalid'
    )
    const revisionId = pin.object.revision
    const { source, title, start, end, from, relation, to, available, previousRevisionId } = edit
    const prior = latest.get(root)
    if (prior) {
      prior.revision.current = false
    }
    const revision = {
      revisionId,
      recordedAt,
      current: true,
      available,
      source,
      title,
      start,
      end,
      from,
      relation,
      to,
      ...(edit.lens ? { lens: edit.lens } : {}),
      ...(trace ? { proposal: describeProposal(trace, edit) } : {}),
      ...(previousRevisionId ? { previousRevisionId } : {})
    }
    const row = { root, revision, pin, importDigest, provenance: change.provenance }
    records.set(revisionId, row)
    latest.set(root, row)
    const proposalId = trace?.proposalId
    receipts.set(edit.requestId, { edit, revisionId, proposalId, importDigest })
    if (available) {
      if (included) {
        included.revision.available = false
      }
      visible.set(root, { seq, row })
      generation = seq
    }
  }
  changes.forEach((change, index) => apply(change, index + 1))

  function publication(turn: AuthorTurn, config: Head) {
    const sequence = String(generation)
    const data: Reviewed = {
      schema: 1,
      profileId: turn.profileId,
      scope: turn.value.scope,
      head: { ...config, identity: turn.identity, publication: sequence, authority: sequence },
      query: { seeds: [], hops: 1, maxNodes: 256, maxEdges: 128 },
      citations: [],
      nodes: [],
      edges: []
    }
    if (view === 'lens') {
      return lensPublication(data, visible, author, generation, config)
    }
    for (const [root, { seq, row }] of visible) {
      const ref = (part: string) => ({
        id: key('world.record', root, part),
        revision: String(seq)
      })
      const from = ref('from')
      const to = ref('to')
      const edge = ref('relation')
      const citation = ref('citation')
      if (!row) {
        data.nodes.push({ key: from, value: null }, { key: to, value: null })
        data.edges.push({ key: edge, value: null })
        data.citations.push({ key: citation, value: null })
        continue
      }
      const { binding, grantEpoch, ...pin } = row.pin
      const revision = row.revision
      data.citations.push({
        key: citation,
        value: {
          evidence: { kind: 'passage', binding, grantEpoch },
          pin,
          source: revision.title,
          object: 'Local text'
        }
      })
      const fact = (label: string) => ({
        label,
        citations: [citation],
        author,
        recordedAt: revision.recordedAt,
        publishedAt: revision.recordedAt,
        state: revision.previousRevisionId ? ('corrected' as const) : ('active' as const)
      })
      data.nodes.push(
        { key: from, value: fact(revision.from) },
        { key: to, value: fact(revision.to) }
      )
      data.edges.push({ key: edge, value: { from, to, ...fact(revision.relation) } })
      data.query.seeds.push(from)
    }
    return data.query.seeds.length
      ? { publication: approval.parse(data), verified: { ...config, sequence } }
      : {}
  }
  return { check, checkTrace, apply, receipts, records, publication }
}
