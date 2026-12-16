import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { time } from '../../shared/rpc-contract/loupist-execution-params'
import type Database from '../sqlite/sync-database'
import type { SqliteRow as Row } from '../sqlite/sqlite-statement'
import { id } from '../../shared/rpc-contract/loupist-execution-params'

import { checkFormat } from './sqlite-format'
import { key, owner, requireThat } from './contract'
import {
  binding,
  decision,
  type Binding,
  resolution,
  setupDraft,
  type Identity
} from './knowledge-boundary'

function audience({ principal, ownerKind, storeWorkspaceId, sessionId, epoch }: Identity) {
  const { hostId, projectId, workspaceId, viewerId } = principal
  return key(
    'knowledge.audience',
    hostId,
    ownerKind,
    projectId,
    workspaceId,
    storeWorkspaceId,
    viewerId,
    sessionId,
    epoch
  )
}

function creatorKey(creator: Identity) {
  return key('knowledge.creator', audience(creator), owner(creator.principal), creator.actor)
}

function parseStage(row: Row, scope: string) {
  requireThat(typeof row.binding === 'string', 'corrupt')
  const link = binding.parse(JSON.parse(row.binding))
  requireThat(
    audience(link.creator) === scope &&
      creatorKey(link.creator) === row.owner &&
      link.input.requestId === row.request &&
      JSON.stringify(link) === row.binding,
    'corrupt'
  )
  return link
}

function parseDecision(row: Row, link: Binding, scope: string, draftId: string) {
  requireThat(typeof row.decision === 'string', 'corrupt')
  const current = decision.parse(JSON.parse(row.decision))
  const { user, apply, draftRevision, receipt } = current
  requireThat(
    user.actor === 'user' &&
      audience(user) === scope &&
      current.bindingHash === key('knowledge.binding', link) &&
      draftRevision === link.draftRevision &&
      apply.draftId === draftId &&
      apply.base === link.input.base &&
      apply.requestId === row.application &&
      (current.state === 'committed') === !!receipt &&
      (!receipt ||
        (receipt.requestId === apply.requestId &&
          receipt.draftId === draftId &&
          receipt.draftRevision === draftRevision &&
          receipt.revision === apply.base + 1)) &&
      JSON.stringify(current) === row.decision,
    'corrupt'
  )
  return current
}

export function verifyStages(db: Database, retained: boolean) {
  const stages = db.prepare('SELECT owner,request,audience,draft,binding FROM knowledge_stages')
  for (const row of stages.iterate()) {
    checkFormat(
      typeof row.audience === 'string' && (row.draft === null || id.safeParse(row.draft).success)
    )
    const link = parseStage(row, row.audience)
    if (retained) {
      verifyRetainedBinding(db, link)
    }
  }
  const history = db.prepare(`SELECT d.*,s.owner,s.request,s.binding,
    (SELECT max(seq) FROM knowledge_decisions WHERE audience=d.audience AND draft=d.draft) AS latest
    FROM knowledge_decisions d LEFT JOIN knowledge_stages s USING(audience,draft)`)
  for (const row of history.iterate()) {
    checkFormat(
      typeof row.seq === 'number' &&
        row.seq > 0 &&
        typeof row.audience === 'string' &&
        typeof row.draft === 'string'
    )
    const link = parseStage(row, row.audience)
    const { state } = parseDecision(row, link, row.audience, row.draft)
    checkFormat(row.latest === row.seq || (state !== 'pending' && state !== 'committed'))
  }
}

const references = lazyZodSchema(() =>
  setupDraft.pick({ vaultId: true, worldRef: true, lensRef: true })
)
type References = z.infer<typeof references>

const definition = lazyZodSchema(() => {
  const [off, fields] = resolution.shape.document.options
  const citation = fields.shape.pins.element
  const source = citation.shape.object.extend({ digest: citation.shape.digest })
  const pin = citation.extend({ binding: citation.shape.digest, grantEpoch: time.positive() })
  return z
    .strictObject({
      world: source,
      lens: source,
      document: z.union([off, fields.extend({ pins: z.array(pin).max(16) })])
    })
    .refine(({ document }) => {
      if (document.settings === 'off') {
        return true
      }
      const { fields, view } = document.settings.fields
      const names = new Set(fields.map((field) => field.id))
      return (
        names.size === fields.length &&
        (!view || names.has(view.fieldId)) &&
        fields.every(
          ({ label }) => label.trim() && Buffer.byteLength(label) <= 256 && !/\p{Cc}/u.test(label)
        ) &&
        document.pins.every(
          ({ selection }) => selection.start < selection.end && selection.end <= 256 * 1024
        )
      )
    })
})

type KnowledgeDefinition = z.infer<typeof definition>
function address(creator: Identity, refs: References) {
  return key('knowledge.resolution.address', creator, refs)
}

function versions(creator: Identity, refs: References, value: KnowledgeDefinition) {
  const scope = key('knowledge.resolution.scope', creator, refs.vaultId)
  const entries = [
    [key('knowledge.world', scope, refs.worldRef), key('knowledge.source', value.world)],
    [key('knowledge.lens', scope, refs.lensRef), key('knowledge.source', value.lens)]
  ]
  for (const { digest, ...object } of [value.world, value.lens]) {
    entries.push([key('knowledge.object', scope, object), digest])
  }
  for (const { object, digest, selection, selectedDigest } of value.document.pins) {
    entries.push(
      [key('knowledge.object', scope, object), digest],
      [key('knowledge.selection', scope, object, selection), selectedDigest]
    )
  }
  return entries
}

export function verifyResolutions(db: Database) {
  const hash = (input: unknown) => typeof input === 'string' && /^[0-9a-f]{64}$/.test(input)
  const retained = db.prepare('SELECT address, fingerprint, body FROM knowledge_resolutions')
  const slots = db.prepare('SELECT slot, digest FROM knowledge_resolution_versions')
  const required = new Set<string>()
  for (const row of retained.iterate()) {
    checkFormat(hash(row.address) && typeof row.body === 'string')
    const value = definition.parse(JSON.parse(row.body))
    checkFormat(
      JSON.stringify(value) === row.body &&
        key('knowledge.resolution', row.address, value) === row.fingerprint
    )
    for (const source of [value.world, value.lens]) {
      required.add(key('knowledge.source', source))
      required.add(source.digest)
    }
    for (const pin of value.document.pins) {
      required.add(pin.digest)
      required.add(pin.selectedDigest)
    }
  }
  const retainedDigests = new Set<string>()
  for (const row of slots.iterate()) {
    checkFormat(hash(row.slot) && typeof row.digest === 'string' && required.has(row.digest))
    retainedDigests.add(row.digest)
  }
  checkFormat(required.size === retainedDigests.size)
}

// Only a persisted stage supplies the identity and source references needed to derive the slots.
function verifyRetainedBinding(db: Database, link: Binding) {
  const {
    creator,
    input: { vaultId, worldRef, lensRef }
  } = link
  const refs = { vaultId, worldRef, lensRef }
  const slot = address(creator, refs)
  const row = db
    .prepare('SELECT fingerprint,body FROM knowledge_resolutions WHERE address=?')
    .get(slot)
  if (!row) {
    return 'absent'
  }
  const value = definition.parse(JSON.parse(String(row.body)))
  const get = db.prepare('SELECT digest FROM knowledge_resolution_versions WHERE slot=?')
  checkFormat(
    row.fingerprint === key('knowledge.resolution', slot, value) &&
      versions(creator, refs, value).every(([name, digest]) => get.get(name)?.digest === digest)
  )
  // A standalone resolver can use the same address. Preserve both histories on disagreement.
  return row.fingerprint === link.fingerprint &&
    key('knowledge.document', project(value, link.fingerprint).document) === link.documentHash
    ? 'matching'
    : 'conflict'
}

function project(value: KnowledgeDefinition, fingerprint: string) {
  const { settings, pins } = value.document
  return resolution.parse({
    fingerprint,
    document: {
      settings,
      pins: pins.map(({ object, routeId, digest, selection, selectedDigest }) => ({
        object,
        routeId,
        digest,
        selection,
        selectedDigest
      }))
    }
  })
}
