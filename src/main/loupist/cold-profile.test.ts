import { build } from 'esbuild'
import Database from '../sqlite/sync-database'
import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, expect, vi } from 'vitest'
import { key } from './contract'
import { worldDestination } from './investment-storage'
import { createRequire } from 'node:module'
import { encode, evidence } from './world/history'
import { registerProfileKnowledge, closeProfileReceipts } from './receipt-client'
import type { KnowledgeSession } from './knowledge-operations'
import { authorized, importWorld, initializeWorld } from './world/publisher'
import type { WorldContext } from './graph/context'
import { worldStorageState } from './knowledge/builtin-processing'
import { builtin } from './knowledge/builtin'
import { importQueue } from './knowledge/ingest'
import { authorizedWorldHits, projectWorld } from './knowledge/world-binding-snapshot'
import { WorldBindingAdapter } from './knowledge/world-binding-adapter'
import {
  encodeWorldHits,
  decodeWorldBundle,
  encodeWorldBundle,
  importWorldBundle,
  listWorldImports
} from './knowledge/world-exchange'
import { profileStorage, retireStorage } from './storage/client'
import { Worker } from 'node:worker_threads'

let workerPath: string
vi.mock('../worker-threads/worker-thread-entry-path', () => ({
  currentWorkerEntryLayout: () => ({}),
  resolveWorkerThreadEntryPath: () => workerPath
}))

const addonPath = resolve(
  process.env.LOUPIST_TEST_KNOWLEDGE_ADDON ??
    (process.platform === 'win32'
      ? `.cache/knowledge/win32-${process.arch}/knowledge.node`
      : '.cache/mac-local/native/knowledge.node')
)
const nativeTest = test.skipIf(
  !existsSync(addonPath) || !['darwin', 'win32'].includes(process.platform)
)
function fixture() {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'loupist-world-')))
  const profileId = 'test'
  const workspace = 'folder:example'
  const sessionId = 'desktop'
  const scope = {
    workspace,
    host: 'local',
    kind: 'project',
    view: 'world',
    owner: '["project","project"]',
    viewer: '["test",null,null,null]',
    sessionId
  } as const
  function start(missing = false): WorldContext {
    const client = registerProfileKnowledge<() => KnowledgeSession | undefined>(directory, {
      profileId,
      addonPath: missing ? join(directory, 'missing.node') : addonPath,
      addonSha256: createHash('sha256').update(readFileSync(addonPath)).digest('hex'),
      desktopSetup: true,
      current: (resolveSession) => resolveSession(),
      invalidate: () => {}
    })
    return {
      scope,
      profileId,
      client,
      signal: new AbortController().signal,
      check: () => {},
      identity: {
        actor: 'user',
        epoch: randomUUID(),
        ownerKind: 'project',
        sessionId,
        storeWorkspaceId: key('knowledge.workspace', workspace, undefined),
        principal: {
          workspaceId: workspace,
          hostId: 'local',
          projectId: 'project',
          viewerId: 'a'.repeat(64),
          callerKey: 'desktop'
        }
      }
    }
  }
  async function prepare() {
    workerPath = join(directory, 'worker.cjs')
    await build({
      entryPoints: [join(__dirname, 'loupist-receipts-worker-entry.ts')],
      outfile: workerPath,
      platform: 'node',
      bundle: true,
      format: 'cjs',
      logLevel: 'silent'
    })
  }
  async function close() {
    await closeProfileReceipts(directory)
    rmSync(directory, { recursive: true, force: true })
  }
  return { directory, scope, start, prepare, close }
}

nativeTest(
  'binds verified World witnesses locally without exporting restricted rows or local identities',
  async () => {
    const { start, prepare, close, scope } = fixture()
    try {
      await prepare()
      const ctx = start()
      const edit = {
        op: 'save',
        requestId: randomUUID(),
        available: true,
        reviewed: true,
        title: 'Supply',
        url: 'https://reports.example.org/공시?rcpNo=20250101#details',
        from: 'Aster',
        relation: 'supplies',
        to: 'Beryl',
        source: 'Private preface. Aster supplies Beryl',
        start: 17,
        end: 37
      } as const
      await authorized(ctx, { scope, purpose: 'editor', edit }, ctx.signal)
      const input = {
        raw: 'symbol,period,metric,unit,currency,basis,scope,lang,scale,value\r\n005930,2024-Q1,매출액,통화,KRW,reported,group,ko,억,7.010\r\n'
      }
      const preview = await importWorld(ctx, { input })
      await importWorld(ctx, { input, review: preview.review })
      const read = (desktop: boolean) =>
        authorizedWorldHits((_view, run) => run(ctx), ctx.signal, desktop)
      const hits = await read(true)
      expect(hits.find((hit) => hit.observation)?.rawRow).toEqual(
        expect.arrayContaining([
          { name: 'symbol', value: '005930' },
          { name: 'scale', value: '억' },
          { name: 'value', value: '7.010' }
        ])
      )
      const adapter = new WorldBindingAdapter(projectWorld(hits, true).subjects)
      const resolved = adapter.resolveEntity({
        key: 'stock',
        name: '삼성전자',
        identifiers: { listing: { mic: 'XKRX', ticker: '005930' } }
      })
      expect(resolved).toMatchObject({ status: 'bound', matchedBy: 'listing' })
      if (resolved.status !== 'bound') {
        throw new Error('unbound')
      }
      expect(adapter.getObservations(resolved.localWorldId)).toMatchObject([
        {
          period: '2024-Q1',
          value: '701000000',
          restricted: true,
          dimension: { currency: 'KRW', shareClass: 'ordinary' }
        }
      ])
      const encoded = encodeWorldHits(await read(false))
      expect(encodeWorldHits(hits)).toEqual(encoded)
      expect(encoded).not.toMatch(/005930|7\.010|Private preface/)
      for (const hit of hits) {
        expect(encoded).not.toContain(hit.revisionId)
        expect(encoded).not.toContain(hit.fromId)
      }
      const imported = decodeWorldBundle(encoded)
      expect(imported.facts).toMatchObject([
        { excerpt: 'Aster supplies Beryl', relation: 'supplies', url: edit.url }
      ])
      expect(imported.observations).toEqual([])
    } finally {
      await close()
    }
  }
)

nativeTest(
  'initializes an empty profile on first use without restoring revoked or changed access',
  async () => {
    const { scope, start, prepare, close, directory } = fixture()
    try {
      await prepare()
      const missing = start(true)
      expect(await worldStorageState((_view, run) => run(missing))).toBe('missing-binary')
      await closeProfileReceipts(directory)
      const ctx = start()
      const status = () => worldStorageState((_view, run) => run(ctx))
      expect(existsSync(join(directory, 'loupist', 'knowledge-v1.sqlite'))).toBe(false)
      const editor = { purpose: 'editor', scope } as const
      await expect(authorized(ctx, { ...editor, passive: true }, ctx.signal)).rejects.toThrow(
        'setup-required'
      )
      expect(existsSync(join(directory, 'loupist', 'knowledge-v1.sqlite'))).toBe(false)
      await expect(
        initializeWorld(ctx, () => {
          throw new Error('denied')
        })
      ).rejects.toThrow('denied')
      expect(await Promise.all([status(), status()])).toEqual(['empty', 'empty'])
      expect(existsSync(join(directory, 'loupist', 'knowledge-v1.sqlite'))).toBe(true)
      await expect(initializeWorld(ctx, () => {})).rejects.toThrow('conflict')
      const edit = {
        op: 'save',
        requestId: randomUUID(),
        reviewed: true,
        available: true,
        title: 'Products',
        source: 'X makes Y',
        start: 0,
        end: 9,
        from: 'X',
        relation: 'makes',
        to: 'Y'
      } as const
      expect((await authorized(ctx, { ...editor, edit }, ctx.signal)).receipt?.requestId).toBe(
        edit.requestId
      )
      const input = {
        raw: 'symbol,period,metric,unit,currency,basis,scope,lang,scale,value\r\n005930,2024-Q1,매출액,통화,KRW,reported,group,ko,억,7.010\r\n'
      }
      const preview = await importWorld(ctx, { input })
      expect(preview.batch.figures).toHaveLength(1)
      await importWorld(ctx, { input, review: preview.review })
      expect(await status()).toBe('ready')
      await closeProfileReceipts(directory)
      const next = start()
      const result = await authorized(next, editor, next.signal)
      expect(result.revisions.map((row) => row.from)).toEqual(['005930', 'X'])
      expect(result.revisions[0].source).toContain('7.010')
      expect(result.revisions[1].source).toBe('X makes Y')
      const change = async (sql: string) => {
        await closeProfileReceipts(directory)
        const db = new Database(join(directory, 'loupist', 'knowledge-v1.sqlite'))
        try {
          db.exec(sql)
        } finally {
          db.close()
        }
        return start()
      }
      const revised = await change(
        "INSERT INTO config(scope,revision,parent,document,rollback_from,preview_hash,approved_by,request_id) SELECT scope,2,1,document,NULL,preview_hash,approved_by,'second' FROM config"
      )
      await expect(authorized(revised, editor, revised.signal)).rejects.toThrow('setup-required')
      await initializeWorld(
        revised,
        () => {},
        async () => true
      )
      expect((await authorized(revised, editor, revised.signal)).revisions).toEqual(
        result.revisions
      )
      const revoked = await change('UPDATE scope_access SET enabled=0,epoch=2')
      await expect(
        initializeWorld(
          revoked,
          () => {},
          async () => true
        )
      ).rejects.toThrow('denied')
      const granted = await change('UPDATE scope_access SET enabled=1,epoch=3')
      await initializeWorld(
        granted,
        () => {},
        async () => false
      )
      await expect(authorized(granted, editor, granted.signal)).rejects.toThrow('setup-required')
      await initializeWorld(
        granted,
        () => {},
        async () => true
      )
      expect((await authorized(granted, editor, granted.signal)).revisions).toEqual(
        result.revisions
      )
    } finally {
      await close()
    }
  }
)

test.skipIf(!existsSync(addonPath) || process.platform !== 'darwin')(
  'migrates 64 interrupted saves and reopens without the retired source',
  async () => {
    const { directory, scope, start, prepare, close } = fixture()
    try {
      await prepare()
      const ctx = start()
      const destination = worldDestination('local', 'test', 'a'.repeat(64), scope)
      const root = join(directory, 'loupist', `world-${destination}`)
      mkdirSync(root, { recursive: true, mode: 0o700 })
      const path = join(root, 'changes.sqlite')
      const pending = Array.from({ length: 64 }, () => ({
        requestId: randomUUID(),
        fingerprint: 'f'.repeat(64)
      }))
      const legacy = new Database(path)
      try {
        legacy.exec(
          'PRAGMA application_id=0x574c4431; PRAGMA user_version=1; CREATE TABLE journal(singleton INTEGER PRIMARY KEY CHECK(singleton=1), body BLOB NOT NULL) STRICT'
        )
        legacy
          .prepare('INSERT INTO journal VALUES(1,?)')
          .run(encode(destination, { scopeEpoch: '1', configRevision: '1' }, [], pending))
      } finally {
        legacy.close()
      }
      chmodSync(path, 0o600)
      await initializeWorld(ctx, () => {})
      const editor = { purpose: 'editor', scope } as const
      const edit = {
        op: 'save',
        requestId: randomUUID(),
        reviewed: true,
        available: true,
        title: 'Fixture',
        source: 'X makes Y',
        start: 0,
        end: 9,
        from: 'X',
        relation: 'makes',
        to: 'Y'
      } as const
      const first = await authorized(ctx, { ...editor, edit }, ctx.signal)
      expect(first.revisions).toHaveLength(1)
      const divergent = new Database(path)
      try {
        divergent.exec("UPDATE journal SET body=x'01'")
      } finally {
        divergent.close()
      }
      await expect(authorized(ctx, editor, ctx.signal)).rejects.toThrow('conflict')
      await closeProfileReceipts(directory)
      rmSync(path)
      const fresh = start()
      expect(await authorized(fresh, { ...editor, edit }, fresh.signal)).toEqual(first)
      const db = new Database(join(directory, 'loupist', 'knowledge-v1.sqlite'))
      try {
        expect(
          db.prepare('SELECT count(*) AS n FROM world_receipt WHERE seq IS NULL').get()?.n
        ).toBe(64)
        db.exec('UPDATE route_access SET enabled=0')
        await expect(authorized(fresh, editor, fresh.signal)).rejects.toThrow()
      } finally {
        db.close()
      }
    } finally {
      await close()
    }
  }
)

async function openStorage(directory: string) {
  const worker = join(directory, 'storage.cjs')
  await build({
    entryPoints: [join(__dirname, 'storage/loupist-worker-entry.ts')],
    outfile: worker,
    platform: 'node',
    bundle: true,
    format: 'cjs',
    logLevel: 'silent'
  })
  return profileStorage(directory, () => new Worker(worker, { workerData: { directory } }))
}

test('reopens imported World evidence at reduced trust without creating the native or Lens stores', async () => {
  const { directory, close } = fixture()
  const owner = { directory, project: 'a'.repeat(64), current: () => true }
  const signal = new AbortController().signal
  const bundle = encodeWorldBundle({
    entities: [{ key: 'a', name: 'Aster' }],
    facts: [
      {
        from: 'a',
        relation: 'supplies',
        object: 'Beryl',
        title: 'Report',
        excerpt: 'Aster supplies Beryl',
        recordedAt: '2026-01-01T00:00:00Z'
      }
    ],
    observations: []
  })
  try {
    await openStorage(directory)
    expect(await importWorldBundle(owner, signal, bundle)).toEqual({ imported: true })
    await retireStorage(directory)
    await openStorage(directory)
    expect(await importWorldBundle(owner, signal, bundle)).toEqual({ imported: false })
    expect(await listWorldImports(owner, signal)).toMatchObject([
      { authorityRank: 10, origin: 'imported_bundle', facts: [{ excerpt: 'Aster supplies Beryl' }] }
    ])
    expect(await listWorldImports({ ...owner, project: 'b'.repeat(64) }, signal)).toEqual([])
    expect(existsSync(join(directory, 'loupist', 'knowledge-v1.sqlite'))).toBe(false)
    expect(existsSync(join(directory, 'loupist', 'lens'))).toBe(false)
  } finally {
    await retireStorage(directory)
    await close()
  }
})

nativeTest(
  'opens authorized v5 conditions without writing to the journal and hides them on revocation',
  async () => {
    const { directory, start, prepare, close } = fixture()
    try {
      await prepare()
      const storage = await openStorage(directory)
      const ctx = start()
      await initializeWorld(ctx, () => {})
      await closeProfileReceipts(directory)
      const path = join(directory, 'loupist', 'knowledge-v1.sqlite')
      const viewer = ctx.identity.principal.viewerId
      const destination = worldDestination('local', 'test', viewer, { ...ctx.scope, view: 'lens' })
      const legacy = {
        scope: JSON.stringify({ hostId: 'local', owner: { project: 'project' } }),
        viewer,
        destination
      }
      const edit = {
        op: 'save',
        requestId: randomUUID(),
        reviewed: true,
        available: true,
        title: 'Rate',
        source: '2.00 %',
        start: 0,
        end: 4,
        from: 'X',
        relation: 'reports',
        to: 'Rate',
        lens: { measurement: 'Rate', unit: '%', support: '>1', requires: [], when: 'supported' }
      } as const
      const { object, selection } = evidence(destination, edit)
      const ref = object.revision
      // Seed v5 through the original native format. The World writer no longer accepts this edit.
      const addon = createRequire(import.meta.url)(addonPath)
      const session = randomUUID()
      const word = new Int32Array(new SharedArrayBuffer(4))
      const invoke = (command: object) => {
        const response = JSON.parse(
          addon.knowledgeV1(
            JSON.stringify({ session, command }),
            ...('action' in command ? [word] : [])
          )
        )
        if (response.Err) {
          throw new Error(String(response.Err))
        }
        return response.Ok
      }
      const journal = (operation: object) =>
        invoke({
          op: 'author',
          identity: ctx.identity,
          version: 1,
          scopeEpoch: '1',
          configRevision: '1',
          action: 'journal',
          request: { destination, view: 'lens', operation }
        })
      invoke({ op: 'open', path })
      try {
        journal({
          kind: 'import',
          source: '',
          digest: createHash('sha256').update('').digest('hex')
        })
        const { generation, stamp } = journal({ kind: 'manifest' })
        journal({
          kind: 'commit',
          generation,
          stamp,
          restricted: false,
          fingerprint: key('world.intent', destination, edit),
          change: {
            author: viewer,
            recordedAt: '2026-01-01T00:00:00Z',
            edit,
            provenance: { origin: 'user-entered', unitBasis: 'user-declared-literal' }
          },
          capture: { object, selection, restricted: false }
        })
      } finally {
        invoke({ op: 'close' })
      }
      const original = readFileSync(path)
      const show = (actor: 'user' | 'agent') =>
        storage.lens(
          {
            scopeKey: 'f'.repeat(64),
            actor,
            legacy,
            request: { action: 'page.show', id: ref }
          },
          () => true,
          ctx.signal
        )
      const migrated = await show('user')
      expect(migrated).toMatchObject({
        page: { revision: 1, restricted: true, body: expect.stringContaining('2.00 %') },
        citations: [{ quote: '2.00 %' }],
        checks: [
          {
            enabled: false,
            triggerWhen: { op: '>', decimal: '1' },
            lastSnapshot: { values: ['2.00'] }
          }
        ]
      })
      expect(await show('user')).toEqual(migrated)
      await expect(show('agent')).rejects.toThrow('missing')

      const unchanged = readFileSync(path)
      expect(unchanged.length).toBe(original.length)
      expect(unchanged.equals(original)).toBe(true)
      const db = new Database(path)
      try {
        db.exec('UPDATE route_access SET enabled=0')
      } finally {
        db.close()
      }
      await expect(show('user')).rejects.toThrow('missing')
    } finally {
      await retireStorage(directory)
      await close()
    }
  }
)

nativeTest(
  'rejects CLI overwrite and withdrawal of a desktop World paste at the same rank',
  async () => {
    const { directory, start, prepare, close } = fixture()
    try {
      await prepare()
      const storage = await openStorage(directory)
      const ctx = start()
      const service = builtin(
        storage,
        'fixture',
        () => true,
        ctx.signal,
        () => {}
      )
      const run = (request: Parameters<typeof service.run>[1], desktop = false) =>
        service.run(
          (view, fn) => fn({ ...ctx, scope: { ...ctx.scope, view } }),
          request,
          undefined,
          desktop
        )
      const fact = {
        title: 'Rate',
        source: '2.00 %',
        start: 0,
        end: 4,
        from: 'X',
        relation: 'reports',
        to: 'Rate'
      }
      const base = { selector: 'id:fixture', action: 'world' as const }
      const proposal = {
        ...base,
        requestId: 'paste',
        verb: 'propose',
        input: JSON.stringify(fact)
      } as const
      const saved = await run(proposal, true)
      if (
        !saved ||
        typeof saved !== 'object' ||
        !('revisionId' in saved) ||
        typeof saved.revisionId !== 'string'
      ) {
        throw new Error('missing revision')
      }
      const ref = saved.revisionId
      await expect(
        run({
          ...proposal,
          requestId: 'replace',
          input: JSON.stringify({ ...fact, source: '3.00 %', previousRevisionId: ref })
        })
      ).rejects.toThrow('denied')
      await expect(run({ ...base, requestId: 'remove', verb: 'withdraw', ref })).rejects.toThrow(
        'denied'
      )
      expect(await run({ ...base, requestId: 'list', verb: 'list' })).toEqual([
        expect.objectContaining({ revisionId: ref, data: expect.stringContaining('2.00 %') })
      ])
    } finally {
      await retireStorage(directory)
      await close()
    }
  }
)

nativeTest(
  'replays direct CLI facts and imports once and restricts replacement or retraction by rank',
  async () => {
    const { directory, scope, start, prepare, close } = fixture()
    try {
      await prepare()
      const storage = await openStorage(directory)
      let ctx = start()
      const service = builtin(
        storage,
        'fixture',
        () => true,
        ctx.signal,
        () => {}
      )
      const selector = 'id:fixture'
      const proposal = {
        selector,
        action: 'world',
        verb: 'propose',
        requestId: 'req-cli',
        input: JSON.stringify({
          title: 'Products',
          source: 'X makes Y',
          start: 0,
          end: 9,
          from: 'X',
          relation: 'makes',
          to: 'Y'
        })
      } as const
      const run = (request: Parameters<typeof service.run>[1], desktop = false) =>
        service.run((_view, fn) => fn(ctx), request, undefined, desktop)
      const receipt = await run(proposal)
      expect(receipt).toMatchObject({ status: 'committed' })
      const raw =
        'symbol,period,metric,unit,currency,basis,scope,lang,value\n005930,2024,Revenue,USD,USD,GAAP,group,en,12.50'
      const trusted = {
        raw: raw.replace('12.50', '11.00'),
        connector: 'mcp:verified',
        rank: 40 as const
      }
      const preview = await importWorld(ctx, { input: trusted })
      const imported = await importWorld(ctx, { input: trusted, review: preview.review })
      const ref = imported.revisionIds![0]
      const replace = {
        ...proposal,
        requestId: 'replace',
        input: JSON.stringify({ ...JSON.parse(proposal.input), previousRevisionId: ref })
      }
      await expect(run(replace)).rejects.toThrow('denied')
      await expect(run(replace, true)).rejects.toThrow('denied')
      await expect(
        run({ selector, action: 'world', verb: 'withdraw', requestId: 'remove', ref })
      ).rejects.toThrow('denied')
      const ingest = (input: string) =>
        importQueue(storage, 'fixture', () => {}).run(
          { selector, action: 'ingest', requestId: 'batch', input },
          (input, review, requestId) => importWorld(ctx, { input, review, requestId }),
          () => true
        )
      const batch = await ingest(raw)
      expect(batch).toMatchObject({
        status: 'committed',
        saved: 1,
        revisionIds: [expect.any(String)]
      })
      await closeProfileReceipts(directory)
      ctx = start()
      expect(await run(proposal)).toEqual(receipt)
      expect(await ingest(raw)).toEqual(batch)
      await expect(ingest(raw.replace('12.50', '14.50'))).rejects.toThrow('conflict')
      const editor = { purpose: 'editor', scope } as const
      const result = await authorized(ctx, editor, ctx.signal)
      expect(result.revisions).toHaveLength(3)
      expect(result.origins?.[result.revisions[2].revisionId]).toEqual(['custom_connection'])
      await run({
        selector,
        action: 'world',
        verb: 'withdraw',
        requestId: 'undo',
        ref: result.revisions[2].revisionId
      })
      const history = await authorized(ctx, editor, ctx.signal)
      expect(history.revisions.map(({ available }) => available)).toEqual([true, true, false])
      const previousRevisionId = result.revisions[2].revisionId
      await run(
        {
          ...proposal,
          requestId: 'restore',
          input: JSON.stringify({ ...JSON.parse(proposal.input), previousRevisionId })
        },
        true
      )
      const restored = await authorized(ctx, editor, ctx.signal)
      expect(restored.origins?.[restored.revisions[0].revisionId]).toContain('custom_connection')
      await expect(
        run({ selector, action: 'world', verb: 'withdraw', requestId: 'remove', ref }, true)
      ).resolves.toMatchObject({ status: 'committed', revisionId: ref })
    } finally {
      await retireStorage(directory)
      await close()
    }
  }
)
