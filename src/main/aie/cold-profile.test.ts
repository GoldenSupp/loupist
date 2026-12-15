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
import { encode } from './world/history'
import { registerProfileKnowledge, closeProfileReceipts } from './receipt-client'
import type { KnowledgeSession } from './knowledge-operations'
import { authorized, importWorld, initializeWorld } from './world/publisher'
import type { WorldContext } from './graph/context'
import { worldStorageState } from '../loupist/knowledge/builtin-processing'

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
      entryPoints: [join(__dirname, 'aie-receipts-worker-entry.ts')],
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
  'only approved World setup enables durable facts and Korean imports in a cold profile',
  async () => {
    const { scope, start, prepare, close, directory } = fixture()
    try {
      await prepare()
      const missing = start(true)
      expect(await worldStorageState((_view, run) => run(missing))).toBe('missing-binary')
      await closeProfileReceipts(directory)
      const ctx = start()
      const status = () => worldStorageState((_view, run) => run(ctx))
      expect(await status()).toBe('setup-required')
      expect(existsSync(join(directory, 'loupist', 'knowledge-v1.sqlite'))).toBe(false)
      const editor = { purpose: 'editor', scope } as const
      await expect(
        initializeWorld(ctx, () => {
          throw new Error('denied')
        })
      ).rejects.toThrow('denied')
      expect(await status()).toBe('setup-required')
      await initializeWorld(ctx, () => {})
      expect(await status()).toBe('empty')
      const lens = { ...ctx, scope: { ...scope, view: 'lens' as const } }
      expect(
        (await authorized(lens, { ...editor, scope: lens.scope }, lens.signal)).revisions
      ).toEqual([])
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
