import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { time } from '../../shared/rpc-contract/aie-execution-params'
import { key } from './contract'
import {
  binding,
  identity,
  KnowledgeFailure,
  resolution,
  type Access,
  type Identity,
  type KnowledgeHost
} from './knowledge-boundary'
import { setupDraft } from './knowledge-setup'
import type { Receipts } from './receipts'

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

export type KnowledgeDefinition = z.infer<typeof definition>
type PermissionRequest = {
  operation: 'remember' | 'resolve' | 'recover'
  current: Identity
  creator: Identity
  refs: References
  value: KnowledgeDefinition
}
export type KnowledgeResolutionPolicy = {
  canRetain(record: Pick<PermissionRequest, 'creator' | 'refs' | 'value'>): boolean
  canUse(request: PermissionRequest): boolean
}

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

// Host only. The permission check must verify current identity, both sources and every private pin.
export function createKnowledgeResolution(store: Receipts, policy: KnowledgeResolutionPolicy) {
  store.transaction((db) =>
    db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_resolutions(
      address TEXT PRIMARY KEY NOT NULL, fingerprint TEXT NOT NULL, body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS knowledge_resolution_versions(
      slot TEXT PRIMARY KEY NOT NULL, digest TEXT NOT NULL
    );
  `)
  )

  function allowed(request: PermissionRequest) {
    try {
      if (request.operation === 'remember') {
        const { creator, refs, value } = request
        if (policy.canRetain(structuredClone({ creator, refs, value })) !== true) {
          return false
        }
      }
      return policy.canUse(structuredClone(request)) === true
    } catch {
      return false
    }
  }

  function remember(creator: Identity, refs: References, value: KnowledgeDefinition) {
    const parsed = z
      .strictObject({ creator: identity, refs: references, value: definition })
      .safeParse({ creator, refs, value })
    if (!parsed.success) {
      throw new KnowledgeFailure('invalid')
    }
    const record = parsed.data
    if (!allowed({ ...record, operation: 'remember', current: record.creator })) {
      throw new KnowledgeFailure('denied')
    }
    const slot = address(record.creator, record.refs)
    const fingerprint = key('knowledge.resolution', slot, record.value)
    const body = JSON.stringify(record.value)
    store.transaction((db) => {
      const put = db.prepare(
        'INSERT INTO knowledge_resolution_versions(slot,digest) VALUES(?,?) ON CONFLICT(slot) DO NOTHING'
      )
      const get = db.prepare('SELECT digest FROM knowledge_resolution_versions WHERE slot=?')
      for (const [name, digest] of versions(record.creator, record.refs, record.value)) {
        put.run(name, digest)
        if (get.get(name)?.digest !== digest) {
          throw new KnowledgeFailure('conflict')
        }
      }
      db.prepare(
        'INSERT INTO knowledge_resolutions(address,fingerprint,body) VALUES(?,?,?) ON CONFLICT(address) DO NOTHING'
      ).run(slot, fingerprint, body)
      const row = db
        .prepare('SELECT fingerprint,body FROM knowledge_resolutions WHERE address=?')
        .get(slot)
      if (row?.fingerprint !== fingerprint || row.body !== body) {
        throw new KnowledgeFailure('conflict')
      }
    })
  }

  function read(
    current: Identity,
    creator: Identity,
    refs: References,
    operation: 'resolve' | 'recover'
  ) {
    const slot = address(creator, refs)
    const result = store.transaction((db) => {
      const row = db
        .prepare('SELECT fingerprint,body FROM knowledge_resolutions WHERE address=?')
        .get(slot)
      if (!row) {
        return
      }
      let value: KnowledgeDefinition
      try {
        value = definition.parse(JSON.parse(String(row.body)))
      } catch {
        return
      }
      const fingerprint = key('knowledge.resolution', slot, value)
      if (fingerprint !== row.fingerprint) {
        return
      }
      const get = db.prepare('SELECT digest FROM knowledge_resolution_versions WHERE slot=?')
      if (
        !versions(creator, refs, value).every(([name, digest]) => get.get(name)?.digest === digest)
      ) {
        return
      }
      return { value, fingerprint }
    })
    return result && allowed({ operation, current, creator, refs, value: result.value })
      ? result
      : undefined
  }

  const resolve: KnowledgeHost['resolve'] = (creator, input) => {
    const current = identity.parse(creator)
    const { vaultId, worldRef, lensRef } = setupDraft.parse(input)
    const result = read(current, current, { vaultId, worldRef, lensRef }, 'resolve')
    return result && project(result.value, result.fingerprint)
  }

  // Validates historical provenance only. Operation, current head and consent checks remain mandatory.
  function recover(access: Pick<Access, 'identity' | 'binding'>) {
    const current = identity.parse(access.identity)
    const link = binding.parse(access.binding)
    const {
      creator,
      input: { vaultId, worldRef, lensRef }
    } = link
    if (
      audience(current) !== audience(creator) ||
      (current.actor !== 'user' &&
        (current.actor !== creator.actor ||
          current.principal.callerKey !== creator.principal.callerKey))
    ) {
      return
    }
    const result = read(current, creator, { vaultId, worldRef, lensRef }, 'recover')
    if (
      result &&
      result.fingerprint === link.fingerprint &&
      key('knowledge.document', project(result.value, result.fingerprint).document) ===
        link.documentHash
    ) {
      return result.value
    }
    return undefined
  }

  return { remember, resolve, recover }
}
