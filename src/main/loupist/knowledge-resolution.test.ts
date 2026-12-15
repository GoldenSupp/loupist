import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { key } from './contract'
import { createKnowledgeSetup } from './knowledge-adapter'
import { KnowledgeReceipts } from './knowledge-receipts'
import { binding, decision, type Identity, type KnowledgeHost } from './knowledge-boundary'
import { createKnowledgeResolution, type KnowledgeDefinition } from './knowledge-resolution'
import { Receipts } from './receipts'

const creator: Identity = {
  principal: {
    hostId: 'local',
    projectId: 'project',
    workspaceId: 'folder:fixture',
    viewerId: 'viewer',
    callerKey: 'caller-private'
  },
  sessionId: 'session',
  storeWorkspaceId: 'workspace',
  epoch: 'epoch-private',
  actor: 'agent',
  ownerKind: 'project'
}
const user: Identity = {
  ...creator,
  actor: 'user',
  principal: { ...creator.principal, callerKey: 'ui' }
}
const refs = { vaultId: 'vault', worldRef: 'world.1', lensRef: 'lens.1' }
const input = { version: 1, requestId: 'stage', base: 0, ...refs } as const
const world = {
  sourceId: 'catalog',
  objectId: 'world',
  revision: 'one',
  representation: 'data',
  digest: 'a'.repeat(64)
}
const lens = { ...world, objectId: 'lens', digest: 'b'.repeat(64) }
const citation = {
  object: { sourceId: 'source', objectId: 'object', revision: 'r1', representation: 'text' },
  routeId: 'route',
  digest: 'c'.repeat(64),
  selection: { start: 0, end: 3 },
  selectedDigest: 'd'.repeat(64)
}
const privatePin = { ...citation, binding: 'e'.repeat(64), grantEpoch: 3 }
const settings = {
  fields: {
    version: 1 as const,
    fields: [{ id: 'n', kind: 'integer' as const, label: '수량' }],
    view: { kind: 'field' as const, fieldId: 'n' },
    operations: []
  }
}
const value = {
  world,
  lens,
  document: { settings, pins: [privatePin] }
} satisfies KnowledgeDefinition
const publicDocument = { settings, pins: [citation] }
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0)) {
    close()
  }
})

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-resolution-'))
  const path = join(dir, 'profile.db')
  let store = new Receipts(path)
  cleanup.push(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const grant = { enabled: true, retain: true, epoch: 3 }
  function open() {
    return createKnowledgeResolution(store, {
      canRetain: () => grant.retain,
      canUse: ({ value }) =>
        grant.enabled && value.document.pins.every((pin) => pin.grantEpoch === grant.epoch)
    })
  }
  return {
    path,
    grant,
    resolver: open(),
    get store() {
      return store
    },
    reopen() {
      store.close()
      store = new Receipts(path)
      return open()
    }
  }
}

test('reopening preserves the complete authorized definition and projects only public evidence', () => {
  const f = fixture()
  f.resolver.remember(creator, refs, value)
  const resolved = f.resolver.resolve(creator, input)!
  expect(resolved.document).toEqual(publicDocument)
  const binding = {
    version: 1 as const,
    creator,
    input,
    draftRevision: 1 as const,
    fingerprint: resolved.fingerprint,
    documentHash: key('knowledge.document', publicDocument)
  }
  const next = f.reopen()
  expect(next.resolve(creator, input)).toEqual(resolved)
  next.remember(creator, refs, value)
  expect(next.resolve(creator, input)).toEqual(resolved)
  expect(next.recover({ identity: user, binding })).toEqual(value)
  expect(
    next.recover({ identity: user, binding: { ...binding, fingerprint: '0'.repeat(64) } })
  ).toBeUndefined()
  expect(
    next.recover({ identity: user, binding: { ...binding, documentHash: '0'.repeat(64) } })
  ).toBeUndefined()
  f.grant.epoch++
  expect(next.resolve(creator, input)).toBeUndefined()
  expect(next.recover({ identity: user, binding })).toBeUndefined()
  expect(() => next.remember(creator, refs, value)).toThrow('denied')
})

test('a changed source, private pin or definition cannot replace immutable input', () => {
  const { resolver } = fixture()
  resolver.remember(creator, refs, value)
  const original = resolver.resolve(creator, input)
  const changed = { ...refs, lensRef: 'lens.2' }
  expect(() =>
    resolver.remember(creator, changed, { ...value, world: { ...world, revision: 'two' } })
  ).toThrow('conflict')
  expect(() =>
    resolver.remember(creator, changed, { ...value, lens: { ...lens, digest: '3'.repeat(64) } })
  ).toThrow('conflict')
  expect(() =>
    resolver.remember(creator, refs, {
      ...value,
      document: { settings, pins: [{ ...privatePin, binding: '4'.repeat(64) }] }
    })
  ).toThrow('conflict')
  expect(() =>
    resolver.remember(creator, refs, { ...value, document: { settings: 'off', pins: [] } })
  ).toThrow('conflict')
  expect(resolver.resolve(creator, input)).toEqual(original)
  expect(resolver.resolve(creator, { ...input, ...changed })).toBeUndefined()
  resolver.remember(creator, changed, {
    ...value,
    lens: { ...lens, revision: 'two' },
    document: { settings: 'off', pins: [] }
  })
  expect(resolver.resolve(creator, { ...input, ...changed })?.document).toEqual({
    settings: 'off',
    pins: []
  })
})

test('an existing mapping grants no other audience or agent access', () => {
  const { resolver } = fixture()
  resolver.remember(creator, refs, value)
  const binding = {
    version: 1 as const,
    creator,
    input,
    draftRevision: 1 as const,
    fingerprint: resolver.resolve(creator, input)!.fingerprint,
    documentHash: key('knowledge.document', publicDocument)
  }
  for (const changed of [
    ...['hostId', 'projectId', 'viewerId', 'workspaceId', 'callerKey'].map((name) => ({
      principal: { ...creator.principal, [name]: 'other' }
    })),
    { ownerKind: 'standaloneBot' as const },
    { storeWorkspaceId: 'other' },
    { sessionId: 'other' },
    { epoch: 'other' }
  ]) {
    const identity = { ...creator, ...changed }
    expect(resolver.resolve(identity, input)).toBeUndefined()
    expect(resolver.recover({ identity, binding })).toBeUndefined()
  }
  expect(resolver.resolve(creator, { ...input, vaultId: 'other' })).toBeUndefined()
})

test('persistence requires independent retention permission and excludes note and credential fields', () => {
  const { store, resolver, grant } = fixture()
  grant.retain = false
  expect(() => resolver.remember(creator, refs, value)).toThrow('denied')
  expect(resolver.resolve(creator, input)).toBeUndefined()
  grant.retain = true
  const raw = {
    ...value,
    document: { settings, pins: [{ ...privatePin, contents: 'synthetic private note' }] }
  }
  const credential = { ...value, world: { ...world, token: 'synthetic secret' } }
  expect(() => resolver.remember(creator, refs, raw)).toThrow('invalid')
  expect(() => resolver.remember(creator, refs, credential)).toThrow('invalid')
  expect(resolver.resolve(creator, input)).toBeUndefined()
  resolver.remember(creator, refs, value)
  const rows = store.transaction((db) => db.prepare('SELECT * FROM knowledge_resolutions').all())
  expect(rows).toHaveLength(1)
  expect(JSON.parse(String(rows[0].body))).toEqual(value)
  expect(JSON.stringify(rows)).not.toMatch(
    /caller-private|epoch-private|synthetic private note|synthetic secret/
  )
  store.transaction((db) => db.exec("UPDATE knowledge_resolutions SET body='{}'"))
  expect(resolver.resolve(creator, input)).toBeUndefined()
})

test('the adapter requires new consent for changed references and rechecks access after display', async () => {
  const f = fixture()
  f.resolver.remember(creator, refs, value)
  const changed = { ...refs, worldRef: 'world.2' }
  f.resolver.remember(creator, changed, { ...value, world: { ...world, revision: 'two' } })
  const resolver = f.reopen()
  const confirmations: string[] = []
  const draft = (draftId: string) => ({
    draftId,
    base: 0,
    revision: 1,
    document: publicDocument,
    intent: '',
    questions: [],
    rollbackFrom: null
  })
  const host: KnowledgeHost = {
    authenticate: (principal) => (principal.callerKey === 'ui' ? user : creator),
    resolve: resolver.resolve,
    authorize: (access) =>
      !!resolver.recover(access) && (access.identity.actor === 'user' || !access.decision),
    decide: async ({ requestId }) => ({ requestId, choice: 'decline' }),
    preview: (_access, { draftId }) => ({
      display: {
        draft: draft(draftId),
        before: { revision: 0, state: { available: { settings: 'blank', pins: [] } } },
        previewHash: '1'.repeat(64)
      },
      confirm(_access, requestId) {
        confirmations.push(requestId)
        return { version: 1, requestId, base: 0, draftId, previewHash: '1'.repeat(64) }
      }
    }),
    call(_access, request) {
      switch (request.action) {
        case 'stage':
          return { draftId: request.worldRef }
        case 'draft':
          return draft(request.draftId)
        case 'apply':
          return {
            operation: 'apply',
            draftId: request.draftId,
            requestId: request.requestId,
            revision: 1,
            draftRevision: 1,
            digest: '2'.repeat(64)
          }
        case 'inspect':
          return { revision: 1, state: { available: publicDocument } }
        case 'receipt':
          return null
      }
    }
  }
  const adapter = createKnowledgeSetup(f.store, host)
  const stage = adapter.port.stage
  const first = await stage(creator.principal, input)
  expect(await stage(creator.principal, input)).toEqual(first)
  expect(await adapter.requestDecision(user.principal, first.draftId)).toEqual({
    status: 'declined'
  })
  await expect(stage(creator.principal, { ...input, ...changed })).rejects.toThrow('conflict')
  const second = await stage(creator.principal, { ...input, ...changed, requestId: 'fresh' })
  expect(second.draftId).not.toBe(first.draftId)
  host.decide = async ({ requestId }) => {
    f.grant.enabled = false
    return { requestId, choice: 'approve' }
  }
  await expect(adapter.requestDecision(user.principal, second.draftId)).rejects.toThrow('denied')
  expect(confirmations).toEqual([])
  f.grant.enabled = true
  host.decide = async ({ requestId }) => ({ requestId, choice: 'approve' })
  expect(await adapter.requestDecision(user.principal, second.draftId)).toEqual({
    status: 'committed',
    committedRevision: 1,
    headRevision: 1
  })
  expect(confirmations).toHaveLength(1)
})

test('legacy adoption retains a pending decision and its immutable source versions under current grants', () => {
  const f = fixture()
  f.resolver.remember(creator, refs, value)
  const resolved = f.resolver.resolve(creator, input)
  if (!resolved) {
    throw new Error('missing fixture')
  }
  const link = binding.parse({
    version: 1,
    creator,
    input,
    draftRevision: 1,
    fingerprint: resolved.fingerprint,
    documentHash: key('knowledge.document', resolved.document)
  })
  const stage = new KnowledgeReceipts(f.store)
  stage.reserve(link)
  stage.attach(link, 'draft')
  const offered = decision.parse({
    user,
    bindingHash: key('knowledge.binding', link),
    apply: {
      version: 1,
      requestId: 'apply',
      draftId: 'draft',
      base: 0,
      previewHash: 'f'.repeat(64)
    },
    draftRevision: 1,
    reviewHash: 'd'.repeat(64),
    state: 'offered'
  })
  stage.offer(offered)
  const pending = stage.transition(offered, 'pending')
  f.store.transaction((db) => db.exec('PRAGMA application_id=0; PRAGMA user_version=0'))
  f.grant.enabled = false
  const next = f.reopen()
  expect(next.recover({ identity: user, binding: link })).toBeUndefined()
  f.grant.enabled = true
  expect(next.recover({ identity: user, binding: link })).toEqual(value)
  const ledger = new KnowledgeReceipts(f.store)
  expect(ledger.read(user, 'draft')).toEqual({ link, current: pending })
  expect(() => ledger.offer(offered)).toThrow('conflict')
  f.store.transaction((db) =>
    db
      .prepare('UPDATE knowledge_resolution_versions SET digest=? WHERE digest=?')
      .run('e'.repeat(64), privatePin.selectedDigest)
  )
  expect(() => new Receipts(f.path).close()).toThrow()
})
