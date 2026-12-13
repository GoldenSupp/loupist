import { createHash, randomUUID } from 'node:crypto'
import * as z from 'zod'
import { searchAssetCatalog, type CatalogAsset } from '../../shared/asset-catalog'
import type { AssetMatch, AssetReply, WatchEntry } from '../../shared/desktop-assets'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { WorkerThreadFactory } from '../worker-threads/worker-thread-transport'
import { choiceForReuse, savedSelection, type Choice } from './asset-selection'
import { AssetCache, type AssetGrant } from './asset-cache'
import { accessWatchlist, assetFields, assetText, type SavedAsset } from './asset-watchlist'

export type AssetRoute = {
  scope: string
  signal: AbortSignal
  current(): boolean
  close(): void
}

const command = lazyZodSchema(() => {
  const grantId = z.uuid()
  return z.discriminatedUnion('action', [
    z.strictObject({ action: z.enum(['read', 'close']), grantId }),
    z.strictObject({
      action: z.literal('search'),
      grantId,
      query: z
        .string()
        .max(256)
        .transform((value) => value.replace(/[\t\n\r]/g, ' '))
        .pipe(assetText),
      limit: z.number().optional()
    }),
    z.strictObject({
      action: z.literal('save'),
      grantId,
      entry: assetFields,
      token: z.uuid().optional()
    }),
    z.strictObject({
      action: z.literal('reuse'),
      grantId,
      id: z.uuid(),
      revision: z.string().regex(/^[a-f0-9]{64}$/)
    }),
    z.strictObject({ action: z.literal('remove'), grantId, id: z.uuid() })
  ])
})

function fingerprint(candidate: CatalogAsset, source: string, revision: number | null) {
  return createHash('sha256')
    .update(JSON.stringify([source, revision, candidate]))
    .digest('hex')
}

class WithdrawnReference extends Error {}

export function createAssetProfile(directory: string, worker: WorkerThreadFactory) {
  let active: { grant: AssetGrant; current(): boolean; close(): void } | undefined
  let cache: AssetCache | undefined
  let stopped = false
  const pending = new Set<Promise<AssetReply | null>>()

  function connect(route: AssetRoute) {
    if (stopped || route.signal.aborted || !route.current()) {
      route.close()
      return null
    }
    active?.close()
    const grantId = randomUUID()
    const grant = Object.freeze({ scope: route.scope, signal: route.signal })
    const choices = new Map<string, Choice>()
    function remember(choice: Choice) {
      const token = randomUUID()
      choices.set(token, choice)
      if (choices.size > 128) {
        choices.delete(choices.keys().next().value!)
      }
      return token
    }
    function close() {
      if (active?.grant === grant) {
        active = undefined
      }
      choices.clear()
      route.close()
    }
    function current() {
      if (stopped || active?.grant !== grant || route.signal.aborted) {
        return false
      }
      if (!route.current()) {
        close()
        return false
      }
      return true
    }
    active = { grant, current, close }
    route.signal.addEventListener('abort', close, { once: true })

    async function evidence(figi: string) {
      if (!current()) {
        throw new Error('Denied')
      }
      cache ??= new AssetCache({
        worker,
        authorize: (request, query, action) =>
          action === 'local' &&
          query.kind === 'figi' &&
          active?.grant === request &&
          active.current()
      })
      const result = await cache.lookup(grant, { kind: 'figi', value: figi }, 'local')
      if (!current()) {
        throw new Error('Denied')
      }
      if (result.status !== 'candidates') {
        return
      }
      const { candidates, stale, asOf, source, revision, refreshDue } = result.evidence
      const listings = candidates.filter((item) => item.figi === figi)
      if (listings.length !== 1) {
        return
      }
      const {
        name,
        ticker,
        exchCode,
        marketSector,
        securityType,
        compositeFIGI,
        shareClassFIGI,
        retrievedAt
      } = listings[0]
      if (!name || !ticker || !securityType) {
        return
      }
      const candidate: CatalogAsset = {
        figi,
        name,
        ticker,
        exchCode,
        marketSector,
        securityType,
        compositeFIGI,
        shareClassFIGI,
        retrievedAt: retrievedAt ?? new Date(asOf).toISOString()
      }
      const digest = fingerprint(candidate, source, revision)
      return { candidate, stale, refreshDue, reference: { figi, digest } }
    }

    async function present({ id, entry, reference }: SavedAsset): Promise<WatchEntry> {
      if (!reference) {
        return { id, asset: entry, status: 'manual' }
      }
      const match = await evidence(reference.figi).catch(() => undefined)
      if (!match) {
        return { id, asset: entry, status: 'missing' }
      }
      if (match.reference.digest !== reference.digest) {
        return { id, asset: entry, status: 'changed' }
      }
      return {
        id,
        asset: { ...entry, candidate: match.candidate },
        selection: savedSelection(
          grant.scope,
          reference,
          match.candidate,
          entry.currency,
          match.stale
        ),
        refreshDue: match.refreshDue,
        status: match.stale ? 'stale' : 'current'
      }
    }

    async function run(request: z.infer<typeof command>): Promise<AssetReply | null> {
      if (!current()) {
        return null
      }
      if (request.action === 'search') {
        const matches: AssetMatch[] = []
        for (const row of searchAssetCatalog(request.query, request.limit)) {
          const found = await evidence(row.figi)
          if (!found) {
            continue
          }
          const { candidate, reference, stale } = found
          const token = remember({ query: request.query.trim(), reference, stale })
          matches.push({ candidate, token, stale: stale || !!found.refreshDue })
        }
        return { action: 'matches', grantId, matches }
      }

      let change: ((rows: SavedAsset[]) => void) | undefined
      if (request.action === 'save') {
        const { entry, token } = request
        const chosen = token && choices.get(token)
        if (token) {
          choices.delete(token)
          if (!chosen || chosen.query !== entry.name.trim()) {
            return { action: 'changed', grantId }
          }
          const latest = await evidence(chosen.reference.figi)
          if (
            !latest ||
            latest.reference.digest !== chosen.reference.digest ||
            latest.stale !== chosen.stale
          ) {
            return { action: 'changed', grantId }
          }
        }
        change = (rows) => {
          if (
            chosen &&
            chosen.origin &&
            !rows.some(
              (row) =>
                row.id === chosen.origin &&
                row.reference?.figi === chosen.reference.figi &&
                row.reference.digest === chosen.reference.digest
            )
          ) {
            throw new WithdrawnReference()
          }
          rows.push({ id: randomUUID(), entry, reference: chosen ? chosen.reference : undefined })
        }
      } else if (request.action === 'remove') {
        change = (rows) => {
          const index = rows.findIndex((row) => row.id === request.id)
          if (index === -1) {
            throw new Error('Missing entry')
          }
          rows.splice(index, 1)
        }
      }
      let rows: SavedAsset[]
      try {
        rows = await accessWatchlist(directory, grant.scope, current, change)
      } catch (error) {
        if (error instanceof WithdrawnReference) {
          return { action: 'changed', grantId }
        }
        throw error
      }
      const entries: WatchEntry[] = []
      for (const row of rows) {
        if (!current()) {
          return null
        }
        entries.push(await present(row))
      }
      if (request.action === 'reuse' && current()) {
        const choice = choiceForReuse(entries, request)
        if (choice) {
          return {
            action: 'list',
            grantId,
            entries,
            reused: { id: request.id, token: remember(choice) }
          }
        }
      }
      return { action: 'list', grantId, entries }
    }
    let tail = Promise.resolve()
    function request(input: unknown) {
      const parsed = command.safeParse(input)
      if (!parsed.success || parsed.data.grantId !== grantId || !current()) {
        return Promise.resolve(null)
      }
      const value = parsed.data
      if (value.action === 'close') {
        close()
        return Promise.resolve(null)
      }
      if (pending.size >= 8) {
        return Promise.resolve(null)
      }
      const work = value.action === 'search' ? run(value) : tail.then(() => run(value))
      const task = work.then(
        (reply) => (current() ? reply : null),
        (): AssetReply | null => (current() ? { action: 'unavailable', grantId } : null)
      )
      if (value.action !== 'search') {
        tail = task.then(() => {})
      }
      pending.add(task)
      void task.then(
        () => pending.delete(task),
        () => pending.delete(task)
      )
      return task
    }
    return { grantId, current, close, request }
  }

  return {
    connect,
    async close() {
      stopped = true
      active?.close()
      await Promise.allSettled(pending)
      await cache?.close()
    }
  }
}
