import type { ChartNotice } from '../../../shared/chart'
import type { ConnectorRank, ImportPreview, StructuredInput } from '../../../shared/loupist/import'
import type { WorldStorageState } from '../../../shared/world-processing'
import { importQueue } from './ingest'
import { fence } from './disclosure'
import { requireThat } from '../../aie/contract'
import { isReadOnlyKnowledgeRequest } from '../context/knowledge-access-policy'
import type { StorageClient } from '../storage/client'
import type { KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
import type { McpServer } from '../../../shared/mcp-servers/mcp-servers'
import { disconnectSource } from './disconnect'
import { sources } from './sources'
import { mount, markdown, type Mount } from './markdown'

export function knowledgeHub(
  storage: StorageClient,
  scope: string,
  workspace: string,
  notify: () => void,
  chartScope: string,
  publish?: (notice: ChartNotice) => void
) {
  const imports = importQueue(storage, chartScope, notify, ({ cursor, objectRef }) =>
    publish?.({ workspace, cursor, objectRef, reveal: {} })
  )
  const record = { family: 'sources' as const, scope }
  const denials = { family: 'source_revocations' as const, scope }
  const revoked = new Set<string>()
  const pending = new Map<string, Set<AbortController>>()
  const revoke = (id: string) => {
    revoked.add(id)
    for (const operation of pending.get(id) ?? []) {
      operation.abort()
    }
    pending.delete(id)
    notify()
  }
  async function run(
    request: KnowledgeRequest,
    current: () => boolean,
    signal: AbortSignal,
    ports: {
      process: (input: StructuredInput, review?: string) => Promise<ImportPreview>
      list: () => Promise<McpServer[]>
      world: () => Promise<WorldStorageState>
      pick?: () => Promise<string | undefined>
      setup: () => Promise<unknown>
      builtin: (req: Extract<KnowledgeRequest, { action: 'world' | 'lens' }>) => Promise<unknown>
    }
  ) {
    requireThat(!('authority' in request), 'invalid_request')
    const { body, version } = await storage.read(record, current)
    const data: Mount[] | { mounts: Mount[]; ranks: Record<string, ConnectorRank> } = body
      ? JSON.parse(body.toString())
      : []
    const { mounts: all, ranks }: { mounts: Mount[]; ranks: Record<string, ConnectorRank> } =
      Array.isArray(data) ? { mounts: data, ranks: {} } : data
    if (all.length) {
      const prior = await storage.read(denials, current)
      const ids: string[] = prior.body ? JSON.parse(prior.body.toString()) : []
      for (const id of ids) {
        revoked.add(id)
      }
    }
    const mounts = all.filter((m) => !revoked.has(m.id))
    const check = () => requireThat(current() && !signal.aborted, 'denied')
    check()
    const save = async (next: Mount[]) => {
      requireThat(!isReadOnlyKnowledgeRequest(request), 'denied')
      requireThat(next.length <= 32, 'too_many_mounts')
      await storage.write(
        record,
        version,
        Buffer.from(JSON.stringify({ mounts: next.filter((m) => !revoked.has(m.id)), ranks })),
        current,
        { signal }
      )
      notify()
    }
    const rank = async (id: string) => {
      const connected = sources(workspace, [], await ports.list()).find(
        (s) => s.id === id && s.kind === 'mcp'
      )
      check()
      requireThat(connected && connected.status !== 'unavailable', 'unknown_source')
      return ranks[id] ?? 30
    }
    if (request.action === 'setRank') {
      requireThat(ports.pick, 'desktop_required')
      await rank(request.source)
      ranks[request.source] = request.rank
      await save(mounts)
      return { status: 'saved' }
    }
    if (
      request.action === 'ingest' ||
      request.action === 'previewImport' ||
      request.action === 'approveImport' ||
      request.action === 'discardImport'
    ) {
      return imports.run(
        request,
        !!ports.pick,
        rank,
        ports.process,
        () => current() && !signal.aborted
      )
    }
    if (request.action === 'sources') {
      const servers = await ports.list().catch(() => [])
      const world = await ports.world()
      check()
      return {
        sources: sources(
          workspace,
          mounts.filter((m) => !revoked.has(m.id)),
          servers
        ).map((source) =>
          source.kind === 'mcp'
            ? {
                ...source,
                capabilities: ['native_mcp_required'],
                desktopOnly: ['setRank'],
                name: ports.pick ? source.name : source.id,
                rank: ranks[source.id] ?? 30
              }
            : source.kind === 'builtin'
              ? {
                  ...source,
                  status: world,
                  capabilities: ['browse', 'read', 'search', 'cite', 'world', 'lens']
                }
              : {
                  ...source,
                  capabilities: ['browse', 'read', 'search', 'cite'],
                  desktopOnly: ['disconnect']
                }
        ),
        ...(ports.pick
          ? {
              imports: imports.list(),
              pendingDisconnects: all.filter((m) => revoked.has(m.id)).map((m) => m.id)
            }
          : {}),
        world,
        native: world === 'ready' || world === 'empty'
      }
    }
    if (request.action === 'connect') {
      if (!ports.pick || !['markdown', 'obsidian'].includes(request.preset)) {
        return ports.setup()
      }
      const path = await ports.pick()
      check()
      if (!path) {
        return { status: 'cancelled' }
      }
      const next = await mount(path)
      requireThat(!mounts.some((m) => m.path === next.path), 'already_connected')
      await save([...mounts, next])
      return { status: 'connected', sourceId: next.id }
    }
    if (request.action === 'world' || request.action === 'lens') {
      const result = await ports.builtin(request)
      check()
      return result
    }
    if (!('source' in request) || !request.source || request.source === 'builtin') {
      const result = await ports.builtin({
        selector: request.selector,
        requestId: request.requestId,
        action: 'world',
        ...(request.action === 'search'
          ? { verb: 'search', query: request.query, cursor: request.cursor }
          : { verb: 'list' })
      })
      check()
      const rows = Array.isArray(result) ? result : []
      if (request.action === 'browse') {
        return { hits: rows, cursor: null }
      }
      if (request.action === 'search') {
        return result
      }
      requireThat(request.action === 'read' || request.action === 'cite', 'invalid_source')
      const row = rows.find((item) => item.revisionId === request.ref)
      requireThat(row && (!request.revision || request.revision === row.revisionId), 'stale')
      return row
    }
    if (request.source.startsWith('mcp:')) {
      return { status: 'native_mcp_required', sourceId: request.source }
    }
    const selected = (request.action === 'disconnect' ? all : mounts).find(
      (m) => m.id === request.source
    )
    requireThat(selected, 'unknown_source')
    if (request.action === 'disconnect') {
      requireThat(ports.pick, 'desktop_required')
      revoke(selected.id)
      await disconnectSource(storage, scope, selected.id, current, signal)
      notify()
      return { status: 'disconnected' }
    }
    const abort = new AbortController()
    const group = pending.get(selected.id) ?? new Set<AbortController>()
    pending.set(selected.id, group)
    group.add(abort)
    const live = AbortSignal.any([abort.signal, signal])
    const notes = markdown(selected, live, () => current() && !revoked.has(selected.id))
    try {
      const result =
        request.action === 'browse' || request.action === 'search'
          ? await notes.search(request.action === 'search' ? request.query : '', request.cursor)
          : await notes.read(request.ref, request.revision, request.lines)
      live.throwIfAborted()
      check()
      if (request.action === 'cite') {
        requireThat(
          request.lines &&
            request.revision &&
            'text' in result &&
            Buffer.byteLength(result.text) <= 1024,
          'invalid_citation'
        )
      }
      if (!ports.pick) {
        if ('text' in result) {
          return { ...result, text: fence(result.text), location: fence(result.location) }
        }
        return {
          ...result,
          hits: result.hits.map((item) => ({ ...item, location: fence(item.location) }))
        }
      }
      return result
    } catch {
      throw new Error('note_unavailable')
    } finally {
      group.delete(abort)
      if (!group.size) {
        pending.delete(selected.id)
      }
    }
  }
  return { run, clear: imports.clear }
}
