import { priceImport } from './price-import'
import { createHash, randomUUID } from 'node:crypto'
import type {
  ConnectorRank,
  ImportPreview,
  ImportTicket,
  StructuredInput
} from '../../../shared/loupist/import'
import type { KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
import { ChartParams } from '../../../shared/rpc-contract/chart-params'
import { requireThat } from '../../aie/contract'
import type { StorageClient } from '../storage/client'

type Staged = {
  ticket: ImportTicket
  input: StructuredInput
  expires: number
  busy?: boolean
  chart?: boolean
  review?: string
}
type Action = Extract<
  KnowledgeRequest,
  { action: 'ingest' | 'previewImport' | 'discardImport' | 'approveImport' }
>
export function importQueue(storage: StorageClient, chartScope: string, notify: () => void) {
  const staged = new Map<string, Staged>()
  const list = () => {
    for (const [key, item] of staged) {
      if (item.expires <= Date.now() && !item.busy) {
        staged.delete(key)
      }
    }
    return Array.from(staged.values(), (v) => v.ticket)
  }
  async function run(
    request: Action,
    desktop: boolean,
    rank: (id: string) => Promise<ConnectorRank>,
    process: (input: StructuredInput, review?: string) => Promise<ImportPreview>,
    current: () => boolean
  ) {
    list()
    if (request.action === 'ingest') {
      const { source: connector, input: raw } = request
      requireThat(!connector || desktop, 'desktop_required')
      const input = connector ? { raw, connector, rank: await rank(connector) } : { raw }
      const digest = createHash('sha256').update(raw).digest('hex')
      requireThat(current() && staged.size < 8, 'queue_unavailable')
      const id = randomUUID()
      const ticket = { id, digest, connector, bytes: Buffer.byteLength(raw) }
      staged.set(id, { ticket, input, expires: Date.now() + 900000 })
      notify()
      return { status: 'approval_required', proposalId: id, digest }
    }
    requireThat(desktop, 'desktop_required')
    const item = staged.get(request.ref)
    requireThat(item && !item.busy, 'stale')
    if (request.action === 'discardImport') {
      staged.delete(request.ref)
      notify()
      return { status: 'discarded' }
    }
    item.busy = true
    try {
      const { input, ticket } = item
      const approval = request.action === 'approveImport' ? request.review : undefined
      requireThat(!approval || approval === item.review, 'stale')
      if (input.connector) {
        const liveRank = await rank(input.connector)
        requireThat(!approval || liveRank === input.rank, 'stale')
        input.rank = liveRank
      }
      requireThat(current() && staged.get(ticket.id) === item, 'denied')
      const result =
        priceImport(input, ticket.digest) ??
        (await process(input, item.chart ? undefined : approval))
      requireThat(current() && result.batch.digest === ticket.digest, 'stale')
      const chart = result.batch.chart
      if (!approval) {
        item.review = result.review
        item.chart = !!chart
        return result
      }
      requireThat(result.review === approval, 'stale')
      if (chart) {
        const payload = ChartParams.parse({
          selector: request.selector,
          objectId: `${chart.symbol.slice(0, 48)} · ${ticket.id}`,
          command: {
            action: 'load',
            bars: chart.bars,
            tf: chart.tf,
            source: `Import ${ticket.digest}`
          }
        })
        await storage.chart(chartScope, payload, 'user', current)
      }
      staged.delete(ticket.id)
      notify()
      return { status: 'committed' }
    } finally {
      item.busy = false
    }
  }
  return { run, list, clear: () => staged.clear() }
}
