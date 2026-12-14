import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import Database from '../../sqlite/sync-database'
import { importQueue } from '../knowledge/ingest'
import { importPreview } from '../../../shared/loupist/import'
import { worldPage, type WorldQuery } from '../../../shared/loupist/world-query'
import { compareFigures, readFigures } from '../../../shared/loupist/lens'
import { sleepBudget } from '../../aie/lens/sleep-budget'
import { fixture } from '../../aie/lens/fixture.test-support'
import { evaluatedIdeas } from '../../aie/lens/idea-watch'
import { replay } from '../../aie/world/history'
import { reviewedChanges } from '../../aie/world/structured'
import { lensDesk } from '../knowledge/lens-desk'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import { beforeAll, afterAll, it, expect } from 'vitest'
import { profileStorage, retireStorage } from './client'
let root: string
const live = () => true
const scope = 'b'.repeat(64)
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'loupist-profile-')))
  await build({
    entryPoints: {
      worker: join(__dirname, 'loupist-worker-entry.ts')
    },
    outdir: root,
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
})
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})
function open(directory: string) {
  return profileStorage(
    directory,
    () => new Worker(join(root, 'worker.cjs'), { workerData: { directory } })
  )
}

it('meters UTC days across profile restarts and excludes edited ideas and their dependents', async () => {
  const directory = await mkdtemp(join(root, 'sleep-'))
  const { input, grant } = fixture()
  const findings = evaluatedIdeas(input, grant.signal)
  const now = () => 86400000
  const edit = { revision: 1, text: 'my checkpoint' }
  input.computations[1].userEdit = edit
  try {
    const first = open(directory)
    await sleepBudget(first, live, { allocation: 19 }, now)
    const edited = evaluatedIdeas(input, grant.signal)
    expect((await sleepBudget(first, live, { scope, findings: edited }, now)).runs).toBe(0)
    expect(input.computations[1].userEdit).toEqual(edit)
    expect((await sleepBudget(first, live, { scope, findings }, now)).draft).toEqual(findings)
    await retireStorage(directory)
    const second = open(directory)
    const run = (scope: string) => sleepBudget(second, live, { scope, findings }, now)
    expect((await run('other')).draft).toBeUndefined()
    await sleepBudget(second, live, { allocation: 100 }, now)
    expect((await run(scope)).draft).toBeUndefined()
    for (const name of ['a', 'b', 'c']) {
      expect((await run(name)).draft).toBeDefined()
    }
    await retireStorage(directory)
    const third = open(directory)
    expect(await sleepBudget(third, live, { scope: 'fifth', findings }, now)).toMatchObject({
      runs: 4,
      draft: undefined
    })
    expect(
      (await sleepBudget(third, live, { scope: 'fifth', findings }, () => 172800000)).runs
    ).toBe(1)
    await expect(sleepBudget(third, live, { scope: 'old', findings }, now)).rejects.toThrow('stale')
  } finally {
    await retireStorage(directory)
  }
})

const binary = process.env.LOUPIST_TEST_KNOWLEDGE_ADDON
it.skipIf(!binary)(
  'follows an offline CSV through contested witnesses, Lens, a free alert and a cited draft',
  async () => {
    const directory = await mkdtemp(join(root, 'offline-'))
    const storage = open(directory)
    const addon = createRequire(import.meta.url)(binary!)
    const session = randomUUID()
    const path = join(directory, 'knowledge-v1.sqlite')
    const word = new Int32Array(new SharedArrayBuffer(4))
    const invoke = (command: object) => {
      const result = JSON.parse(
        addon.knowledgeV1(
          JSON.stringify({ session, command }),
          ...('action' in command ? [word] : [])
        )
      )
      if (result.Err) {
        throw new Error(String(result.Err))
      }
      return result.Ok
    }
    const identity = fixture().input.head.scope
    identity.principal.hostId = 'local'
    identity.principal.projectId = 'fixture'
    const owner = JSON.stringify({ hostId: 'local', owner: { project: 'fixture' } })
    try {
      invoke({ op: 'open', path })
      const db = new Database(path)
      try {
        db.prepare('INSERT INTO scope_access VALUES(?,?,1,1)').run(owner, 'viewer')
        const doc = {
          settings: {
            fields: {
              version: 1,
              fields: [{ id: 'item', kind: 'text', label: 'Item' }],
              view: null,
              operations: []
            }
          },
          pins: []
        }
        db.prepare(
          "INSERT INTO config(scope,revision,parent,document,preview_hash,approved_by,request_id) VALUES(?,1,0,?,'a','b','c')"
        ).run(owner, JSON.stringify(doc))
      } finally {
        db.close()
      }
      const journal = (operation: object) =>
        invoke({
          op: 'author',
          identity,
          version: 1,
          scopeEpoch: '1',
          configRevision: '1',
          action: 'journal',
          request: { destination: scope, view: 'world', operation }
        })
      let generation = journal({
        kind: 'import',
        source: '',
        digest: createHash('sha256').update('').digest('hex')
      })
      const queue = importQueue(storage, scope, () => {})
      const csv = async (...rows: string[]) => {
        const raw = ['symbol,period,metric,unit,currency,basis,scope,lang,value', ...rows].join(
          '\r\n'
        )
        const submit = (request: Parameters<typeof queue.run>[0], desktop: boolean) =>
          queue.run(
            request,
            desktop,
            async () => 30,
            async (input, review) => {
              const op = { kind: 'structured', generation, input }
              const preview = importPreview.parse(journal(op))
              if (review) {
                const changes = reviewedChanges(
                  input,
                  preview,
                  'viewer',
                  scope,
                  replay(scope, 'viewer', [])
                )
                generation = journal({ ...op, approval: { review, changes } })
              }
              return preview
            },
            () => true
          )
        const base = { selector: 'id:fixture', requestId: randomUUID() }
        const before = generation
        expect(await submit({ ...base, action: 'ingest', input: raw }, false)).toMatchObject({
          status: 'approval_required'
        })
        const ref = queue.list()[0].id
        const preview = importPreview.parse(
          await submit({ ...base, action: 'previewImport', ref }, true)
        )
        expect(preview.batch.figures).toHaveLength(rows.length)
        const approve = { ...base, action: 'approveImport' as const, ref, review: preview.review }
        await expect(submit(approve, false)).rejects.toThrow('desktop_required')
        expect(generation).toBe(before)
        expect(await submit(approve, true)).toMatchObject({ status: 'committed' })
      }
      await csv(
        '005930,2024,매출액,USD,USD,GAAP,group,ko,12.50',
        '7203.T,2024,売上高,USD,USD,GAAP,group,ja,10',
        '005930,2024,조정 매출액,USD,USD,GAAP,group,ko,15',
        '7203.T,2024,Non-GAAP Revenue,USD,USD,GAAP,group,en,20',
        '7203.T,2024,Adjusted Revenue,USD,USD,GAAP,group,en,14'
      )
      const query = async (request: WorldQuery) =>
        worldPage.parse(journal({ kind: 'query', desktop: true, request }))
      const { hits } = await query({ mode: 'neighborhood' })
      const left = hits.find((h) => h.excerpt === '12.50')!
      const right = hits.find((h) => h.excerpt === '10')!
      let live = true
      const events: boolean[] = []
      const desk = lensDesk(storage, scope, {
        current: () => live,
        query,
        ideas: async () => ({ seq: 0, findings: [] }),
        changed: (alert) => events.push(alert)
      })
      const initial = await desk.run({
        action: 'follow',
        entity: left.fromId,
        revision: left.revisionId,
        counter: '<11'
      })
      expect(initial).toMatchObject({ alerts: [], armed: false, runs: 0, allocation: 0 })
      await csv('005930,2024,Revenue,USD,USD,GAAP,group,en,9.25')
      const ids = [left.fromId, right.fromId]
      const matrix = compareFigures(ids, (await readFigures(query, ids)).hits)
      expect(matrix).toHaveLength(2)
      const witnesses = matrix.find((r) => !r.adjusted)!.cells[0]
      expect(witnesses.map((h) => h.excerpt).sort()).toEqual(['12.50', '9.25'])
      expect(
        witnesses.every(
          (h) => h.contested && h.citation.revisionId === h.revisionId && h.authorityRank === 10
        )
      ).toBe(true)
      expect(left.citation.cell).toMatchObject({
        label: '매출액',
        shareClass: 'ordinary',
        row: expect.any(Number)
      })
      expect(
        matrix.find((r) => r.adjusted)?.cells.map((c) => c.map((h) => h.citation.cell?.label))
      ).toEqual([['조정 매출액'], ['Adjusted Revenue']])
      await desk.refresh('commit')
      await desk.refresh('commit')
      expect(events.filter(Boolean)).toHaveLength(1)
      const alert = await desk.run({ action: 'read' })
      expect(alert.alerts[0].revisions.sort()).toEqual(witnesses.map((h) => h.revisionId).sort())
      expect(alert.runs).toBe(0)
      await desk.run({ action: 'sleep', armed: true, allocation: 40 })
      await desk.refresh('tick')
      await desk.refresh('tick')
      const result = await desk.run({ action: 'read' })
      expect(result.runs).toBe(1)
      expect(result.drafts[0][0].revisions.sort()).toEqual(
        witnesses.map((h) => h.revisionId).sort()
      )
      live = false
      await desk.refresh('tick')
      live = true
      expect(await desk.run({ action: 'read' })).toMatchObject({
        armed: false,
        watches: [],
        alerts: [],
        drafts: []
      })
    } finally {
      invoke({ op: 'close' })
      await retireStorage(directory)
    }
  }
)
