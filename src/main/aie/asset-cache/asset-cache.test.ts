import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { AssetCache, type AssetGrant, type MappingQuery, type OpenFigiTransport } from './index'

let root: string
let cache: AssetCache
const start = Date.UTC(2026, 11, 12)
const query: MappingQuery = { kind: 'ticker', value: '000ZZ', exchCode: 'upbt' }
const row = {
  figi: 'BBG999999904',
  name: 'Synthetic',
  ticker: '000ZZ',
  exchCode: 'upbt',
  marketSector: 'Equity',
  securityType: 'Common Stock',
  compositeFIGI: 'BBG999999913',
  shareClassFIGI: null
}
const grant: AssetGrant = { scope: 'a', signal: new AbortController().signal }
const ok = (data: unknown) => ({ status: 200, body: JSON.stringify(data) })

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'asset-cache-'))
  await build({
    entryPoints: [join(__dirname, 'asset-cache-worker-entry.ts')],
    outfile: join(root, 'worker.cjs'),
    platform: 'node',
    format: 'cjs',
    bundle: true,
    logLevel: 'silent'
  })
})

afterEach(async () => {
  await cache?.close()
})
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

async function profile() {
  const directory = await mkdtemp(join(root, 'profile-'))
  return () => new Worker(join(root, 'worker.cjs'), { workerData: { directory } })
}

it('retains dated candidates across reopen and correction, with an invalidation barrier per scope', async () => {
  const worker = await profile()
  let now = start
  const options = { worker, authorize: () => true, now: () => now }
  cache = new AssetCache({ ...options, transport: async () => ok([{ data: [row] }]) })
  await cache.lookup(grant, query, 'public')
  await cache.close()
  cache = new AssetCache(options)
  expect(await cache.lookup(grant, { ...query, value: ' 000ZZ ' }, 'public')).toMatchObject({
    status: 'candidates',
    evidence: { source: 'cache', stale: false, asOf: start, candidates: [{ figi: 'BBG999999904' }] }
  })
  expect(await cache.lookup(grant, { ...query, exchCode: 'UPBT' })).toMatchObject({
    status: 'pending'
  })
  expect(await cache.lookup({ ...grant, scope: 'b' }, query)).toMatchObject({ status: 'pending' })
  now += 86_400_001
  expect(await cache.lookup(grant, query, 'public')).toMatchObject({
    status: 'pending',
    reason: 'offline',
    lastKnown: { asOf: start, stale: true }
  })
  await cache.close()
  cache = new AssetCache({
    ...options,
    transport: async () => ok([{ data: [{ ...row, figi: 'BBG999999922' }] }])
  })
  await cache.lookup(grant, query, 'refresh')
  await cache.invalidate(grant, query)
  expect(await cache.lookup(grant, query)).toMatchObject({ status: 'pending', reason: 'uncached' })
  expect(await cache.history(grant, query)).toMatchObject([
    { kind: 'invalidated' },
    { candidates: [{ figi: 'BBG999999922' }] },
    { candidates: [{ figi: 'BBG999999904' }] }
  ])
})

it('isolates job failures, rejects damaged evidence and expires only confirmed misses', async () => {
  let now = start
  const other: MappingQuery = { kind: 'ticker', value: 'ZZOTHER' }
  const missing: MappingQuery = { kind: 'ticker', value: 'ZZMISS' }
  const jobs = [{ data: [row] }, { error: 'retry' }, { warning: 'No identifier found.' }]
  let response = ok(jobs)
  cache = new AssetCache({
    worker: await profile(),
    authorize: () => true,
    now: () => now,
    transport: async () => response
  })
  expect(await cache.map(grant, [query, other, missing, query], 'public')).toMatchObject([
    { status: 'candidates' },
    { status: 'pending' },
    { status: 'miss' },
    { status: 'candidates' }
  ])
  response = ok([{ data: [row, { ...row, shareClassFIGI: 'BBG999999914' }] }])
  expect(await cache.lookup(grant, query, 'refresh')).toMatchObject({
    status: 'candidates',
    evidence: {
      partial: true,
      revision: null,
      candidates: [{ figi: 'BBG999999904' }]
    }
  })
  response = ok([{ warning: 'No identifier found.' }])
  expect(await cache.map(grant, [query, other], 'refresh')).toMatchObject([
    { status: 'pending', lastKnown: { partial: false } },
    { status: 'pending' }
  ])
  expect(await cache.lookup(grant, other)).toMatchObject({ status: 'pending' })
  expect(await cache.lookup(grant, missing)).toMatchObject({ status: 'miss' })
  now += 300_001
  expect(await cache.lookup(grant, missing)).toMatchObject({ status: 'pending' })
})

it('keeps search pagination and rate limits separate from mapping evidence', async () => {
  const name = { kind: 'english-name', value: 'Synthetic', includeUnlistedEquities: true } as const
  let now = start
  let response: Awaited<ReturnType<OpenFigiTransport>> = {
    status: 429,
    body: '',
    retryAfterMs: 20_000
  }
  cache = new AssetCache({
    worker: await profile(),
    authorize: () => true,
    now: () => now,
    transport: async () => response
  })
  expect(await cache.lookup(grant, name, 'public')).toMatchObject({
    status: 'pending',
    reason: 'rate-limit',
    retryAt: start + 20_000
  })
  response = ok([{ data: [row] }])
  expect(await cache.lookup(grant, query, 'public')).toMatchObject({ status: 'candidates' })
  response = ok({ data: [row], next: 'another-page' })
  expect(await cache.lookup(grant, name, 'public')).toMatchObject({
    status: 'pending',
    reason: 'rate-limit'
  })
  now += 20_000
  expect(await cache.lookup(grant, name, 'public')).toMatchObject({
    status: 'candidates',
    evidence: { partial: true }
  })
  expect(await cache.lookup(grant, { ...name, includeUnlistedEquities: false })).toMatchObject({
    status: 'pending'
  })
})

it('rolls back the whole mapping snapshot if another refresh wins its last key', async () => {
  const worker = await profile()
  const other = { ...query, exchCode: 'XX' }
  const first = { ...row, compositeFIGI: row.figi, shareClassFIGI: 'BBG999999931' }
  const second = { ...row, exchCode: 'XX', figi: 'BBG999999922', shareClassFIGI: 'BBG999999931' }
  const initial = ok([{ data: [first] }, { data: [second] }])
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let transport: OpenFigiTransport = async () => initial
  cache = new AssetCache({
    worker,
    authorize: () => true,
    transport: (...args) => transport(...args)
  })
  await cache.map(grant, [query, other], 'refresh-snapshot')
  transport = async () =>
    ok([{ data: [{ ...first, figi: 'BBG999999959' }] }, { error: 'incomplete' }])
  expect(await cache.map(grant, [query, other], 'refresh-snapshot')).toMatchObject([
    { reason: 'incomplete-snapshot' },
    { reason: 'incomplete-snapshot' }
  ])
  transport = async () => {
    entered.resolve()
    await release.promise
    return ok([{ data: [{ ...first, figi: 'BBG999999959' }] }, { data: [second] }])
  }
  const late = cache.map(grant, [query, other], 'refresh-snapshot')
  await entered.promise
  transport = async () => ok([{ data: [{ ...second, figi: 'BBG999999940' }] }])
  await cache.lookup(grant, other, 'refresh')
  release.resolve()
  expect(await late).toMatchObject([{ reason: 'superseded' }, { reason: 'superseded' }])
  await cache.close()
  cache = new AssetCache({ worker, authorize: () => true })
  expect(await cache.map(grant, [query, other])).toMatchObject([
    {
      evidence: {
        candidates: [
          {
            figi: 'BBG999999904',
            compositeFIGI: 'BBG999999904',
            shareClassFIGI: 'BBG999999931',
            exchCode: 'upbt'
          }
        ]
      }
    },
    {
      evidence: {
        candidates: [
          {
            figi: 'BBG999999940',
            compositeFIGI: 'BBG999999913',
            shareClassFIGI: 'BBG999999931',
            exchCode: 'XX'
          }
        ]
      }
    }
  ])
})

it('discards a late public response when authority changes and fences a racing invalidation', async () => {
  let active = grant
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<void>()
  const correction = Promise.withResolvers<void>()
  cache = new AssetCache({
    worker: await profile(),
    authorize: (g) => g === active,
    transport: async () => {
      if (active === grant) {
        first.resolve()
        await reply.promise
      } else {
        second.resolve()
        await correction.promise
        return { status: 429, body: '' }
      }
      return ok([{ data: [row] }])
    }
  })
  const revoked = cache.lookup(grant, query, 'public')
  await first.promise
  active = { ...grant }
  reply.resolve()
  await expect(revoked).rejects.toThrow('Asset access revoked')
  expect(await cache.history(active, query)).toEqual([])
  const pending = cache.lookup(active, query, 'public')
  await second.promise
  await cache.invalidate(active, query)
  correction.resolve()
  expect(await pending).toEqual({ status: 'pending', reason: 'superseded' })
  expect(await cache.history(active, query)).toMatchObject([{ kind: 'invalidated' }])
})

it('prevents non-read grants from using their action as a batch lookup mode', async () => {
  const invalidator = { ...grant }
  const historian = { ...grant }
  cache = new AssetCache({
    worker: await profile(),
    authorize: (g, _q, action) =>
      g === grant ||
      (g === invalidator && action === 'invalidate') ||
      (g === historian && action === 'history'),
    transport: async () => ok([{ data: [row] }])
  })
  await cache.lookup(grant, query, 'public')
  for (const restricted of [invalidator, historian]) {
    for (const mode of ['local', 'public', 'refresh', 'refresh-snapshot'] as const) {
      await expect(cache.map(restricted, [query], mode)).rejects.toThrow('Asset access revoked')
    }
  }
  for (const [g, action] of [
    [invalidator, 'invalidate'],
    [historian, 'history'],
    [grant, null],
    [grant, 'unknown']
  ] as const) {
    await expect(Reflect.apply(cache.map, cache, [g, [query], action])).rejects.toThrow(
      'Invalid mapping mode'
    )
  }
  expect(await cache.map(grant, [query])).toMatchObject([
    { evidence: { candidates: [{ figi: 'BBG999999904' }] } }
  ])
})

it('keeps an evicted decision newer than late lookups, atomic snapshots and the catalog after reopen', async () => {
  const worker = await profile()
  const options = { worker, authorize: () => true, now: () => Date.UTC(2026, 11, 12, 9) }
  const seed: MappingQuery = { kind: 'ticker', value: '005930', exchCode: 'KS' }
  const other = { ...query, exchCode: 'XX' }
  const release = Promise.withResolvers<void>()
  const single = Promise.withResolvers<void>()
  const batch = Promise.withResolvers<void>()
  let transport: OpenFigiTransport = async () => {
    single.resolve()
    await release.promise
    return ok([{ data: [row] }])
  }
  cache = new AssetCache({ ...options, transport: (...args) => transport(...args) })
  const late = cache.lookup(grant, query, 'public')
  await single.promise
  transport = async () => {
    batch.resolve()
    await release.promise
    return ok([
      { data: [{ ...row, exchCode: 'XX' }] },
      { data: [{ ...row, ticker: '005930', exchCode: 'KS' }] }
    ])
  }
  const snapshot = cache.map(grant, [other, seed], 'refresh-snapshot')
  await batch.promise
  transport = async (request) =>
    ok(JSON.parse(request.body).map(() => ({ warning: 'No identifier found.' })))
  expect(await cache.map(grant, [query, seed], 'refresh')).toMatchObject([
    { status: 'miss' },
    { status: 'miss', lastKnown: { source: 'catalog', stale: true } }
  ])
  const fill = Array.from({ length: 256 }, (_, n): MappingQuery => ({
    kind: 'ticker',
    value: `ZZMISS${n}`
  }))
  for (let i = 0; i < fill.length; i += 5) {
    await cache.map(grant, fill.slice(i, i + 5), 'public')
  }
  expect(await cache.history(grant, query)).toEqual([])
  expect(await cache.history(grant, seed)).toEqual([])
  expect(await cache.lookup(grant, fill[0])).toMatchObject({ status: 'miss' })
  release.resolve()
  expect(await late).toMatchObject({ reason: 'superseded' })
  expect(await snapshot).toMatchObject([{ reason: 'superseded' }, { reason: 'superseded' }])
  await cache.close()
  cache = new AssetCache(options)
  expect(await cache.lookup(grant, query)).toMatchObject({ status: 'pending' })
  expect(await cache.lookup(grant, other)).toMatchObject({ status: 'pending' })
  expect(await cache.lookup(grant, seed, 'public')).toMatchObject({
    status: 'pending',
    reason: 'offline',
    lastKnown: { source: 'catalog', stale: true }
  })
  expect(await cache.lookup({ ...grant, scope: 'b' }, seed)).toMatchObject({
    evidence: { source: 'catalog', stale: false }
  })
  expect(await cache.lookup(grant, { ...seed, value: '005935' })).toMatchObject({
    evidence: { source: 'catalog', stale: false }
  })
})
