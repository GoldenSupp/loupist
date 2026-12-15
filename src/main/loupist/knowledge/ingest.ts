import { createHash } from 'node:crypto'
import type { ChartState } from '../../../shared/chart'
import type {
  ConnectorRank,
  ImportPreview,
  ImportTicket,
  StructuredInput
} from '../../../shared/loupist/import'
import type { KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
import { ChartParams } from '../../../shared/rpc-contract/chart-params'
import { requireThat } from '../contract'
import type { StorageClient } from '../storage/client'
import { journalRequestId } from '../world/structured'
import { priceImport } from './price-import'

export type ProcessImport = (
  input: StructuredInput,
  review?: string,
  requestId?: string
) => Promise<ImportPreview & { revisionIds?: string[] }>

type Staged = {
  ticket: ImportTicket
  input: StructuredInput
  expires: number
  review?: string
}
type Action = Extract<
  KnowledgeRequest,
  { action: 'ingest' | 'previewImport' | 'discardImport' | 'approveImport' }
>
export function importQueue(
  storage: StorageClient,
  chartScope: string,
  notify: () => void,
  chartChanged?: (state: ChartState) => void
) {
  const completed = new Map<string, { ticket: ImportTicket; expires: number; receipt: object }>()
  const staged = new Map<string, Staged>()
  const active = new Set<string>()
  const list = () => {
    for (const entries of [completed, staged]) {
      for (const [key, item] of entries) {
        if (item.expires <= Date.now() && !active.has(key)) {
          entries.delete(key)
        }
      }
    }
    return Array.from(staged.values(), (v) => v.ticket)
  }
  async function run(
    request: Action,
    desktop: boolean,
    rank: (id: string) => Promise<ConnectorRank>,
    process: ProcessImport,
    current: () => boolean
  ) {
    list()
    requireThat(current(), 'denied')
    let item: Staged
    if (request.action === 'ingest') {
      const { source: connector, input: raw } = request
      requireThat(!connector || desktop, 'desktop_required')
      const digest = createHash('sha256').update(raw).digest('hex')
      const id = journalRequestId('import', chartScope, desktop, request.requestId)
      const existing = completed.get(id) ?? staged.get(id)
      if (existing) {
        requireThat(
          existing.ticket.digest === digest && existing.ticket.connector === connector,
          'request_conflict'
        )
        if ('receipt' in existing) {
          return existing.receipt
        }
      }
      requireThat(completed.size < 1024 && active.size < 8, 'queue_unavailable')
      const ticket = { id, digest, connector, bytes: Buffer.byteLength(raw) }
      item = { ticket, input: { raw, connector }, expires: Date.now() + 900000 }
    } else {
      requireThat(desktop, 'desktop_required')
      const prior = staged.get(request.ref)
      requireThat(prior, 'stale')
      item = prior
    }
    const { input, ticket } = item
    const { id, digest } = ticket
    requireThat(!active.has(id), 'busy')
    active.add(id)
    const check = () => requireThat(current() && active.has(id), 'denied')
    const finish = (receipt: object) => {
      completed.set(id, { ticket, receipt, expires: Date.now() + 900000 })
      staged.delete(id)
      notify()
      return receipt
    }
    try {
      if (request.action === 'discardImport') {
        return finish({ status: 'discarded' })
      }
      const approval = request.action === 'approveImport' ? request.review : undefined
      requireThat(!approval || approval === item.review, 'stale')
      if (input.connector) {
        const liveRank = await rank(input.connector)
        requireThat(!approval || liveRank === input.rank, 'stale')
        input.rank = liveRank
      }
      check()
      const preview = priceImport(input, digest) ?? (await process(input))
      check()
      requireThat(
        preview.batch.digest === digest && (!approval || preview.review === approval),
        'stale'
      )
      if (request.action === 'previewImport') {
        item.review = preview.review
        return preview
      }
      const { chart, figures, identityReview } = preview.batch
      if (!chart && !figures.length) {
        if (desktop) {
          requireThat(staged.has(id) || staged.size < 8, 'queue_unavailable')
          staged.set(id, item)
          notify()
        }
        return { status: 'incomplete', digest, unresolved: identityReview.length }
      }
      if (chart) {
        const payload = ChartParams.parse({
          selector: request.selector,
          objectId: `${chart.symbol.slice(0, 48)} · ${id}`,
          command: {
            action: 'load',
            bars: chart.bars,
            tf: chart.tf,
            source: `Import ${digest}`
          }
        })
        const { state } = await storage.chart(chartScope, payload, 'user', current)
        check()
        requireThat(state, 'unavailable')
        chartChanged?.(state)
        return finish({ status: 'committed', digest, chartId: state.objectRef.id })
      }
      if (input.connector) {
        requireThat((await rank(input.connector)) === input.rank, 'stale')
      }
      check()
      const result = await process(input, preview.review, id)
      check()
      requireThat(result.review === preview.review, 'stale')
      return finish({
        status: 'committed',
        digest,
        revisionIds: result.revisionIds,
        saved: figures.length,
        conflicts: result.conflicts.filter(Boolean).length
      })
    } finally {
      active.delete(id)
    }
  }
  return {
    run,
    list,
    clear() {
      active.clear()
      staged.clear()
      completed.clear()
    }
  }
}
