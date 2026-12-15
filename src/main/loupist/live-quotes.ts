import type { ChartState } from '../../shared/chart'
import { replaySource } from '../../shared/chart-sample'
import type { WatchEntry, WatchQuote } from '../../shared/desktop-assets'
import type { PortfolioReceipt } from '../../shared/loupist/portfolio'
import type { PortfolioRequest } from '../../shared/rpc-contract/loupist-params'

type Point = {
  quote: WatchQuote
  expires: number
  market?: string
  symbols: string[]
  scope?: string
}

function symbol(value: string) {
  return value.trim().toUpperCase()
}

export class LiveQuotes {
  private charts = new Map<string, Point>()
  private books = new Map<string, Map<string, Point>>()
  private timer?: NodeJS.Timeout
  private version = 0

  constructor(private readonly changed: () => void) {}

  clear() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.charts.clear()
    this.books.clear()
    this.version++
  }

  private publish() {
    this.version++
    const now = Date.now()
    let next = Infinity
    const prune = (points: Map<string, Point>) => {
      for (const [id, point] of points) {
        if (point.expires <= now) {
          points.delete(id)
        } else {
          next = Math.min(next, point.expires)
        }
      }
    }
    prune(this.charts)
    for (const [id, points] of this.books) {
      prune(points)
      if (!points.size) {
        this.books.delete(id)
      }
    }
    clearTimeout(this.timer)
    if (Number.isFinite(next)) {
      this.timer = setTimeout(() => this.publish(), next - now)
      this.timer.unref()
    }
    this.changed()
  }

  chart(scope: string, state: ChartState) {
    const id = JSON.stringify([scope, state.objectRef.id])
    const feed = state.feed
    if (!feed?.quote || feed.reconnecting || state.sample || state.source === replaySource) {
      if (this.charts.delete(id)) {
        this.publish()
      }
      return
    }
    this.charts.set(id, {
      scope,
      symbols: [symbol(state.objectRef.id)],
      quote: { ...feed.quote, source: 'chart' },
      expires: feed.received + 30000
    })
    this.publish()
  }

  portfolio(request: PortfolioRequest, receipt: PortfolioReceipt) {
    if (receipt.status !== 'committed' && receipt.status !== 'resnapshot_required') {
      return
    }
    const book = receipt.objectRef
    if (request.action !== 'stream' || receipt.status !== 'committed' || receipt.mode !== 'live') {
      if (request.action !== 'rename' && this.books.delete(book)) {
        this.publish()
      }
      return
    }
    const { frame } = request
    const rows = this.books.get(book) ?? new Map<string, Point>()
    if (frame.kind === 'snapshot') {
      rows.clear()
    } else {
      for (const id of frame.removed) {
        rows.delete(id)
      }
    }
    const expires = Date.now() + 30000
    for (const row of frame.kind === 'snapshot' ? frame.holdings : frame.upserts) {
      rows.delete(row.positionId)
      if (row.quote && !row.isCash) {
        rows.set(row.positionId, {
          symbols: [row.assetId ?? '', row.name, row.positionId].filter(Boolean).map(symbol),
          market: row.market ? symbol(row.market) : undefined,
          expires,
          quote: {
            source: 'portfolio',
            price: row.quote.price,
            changePercent: row.quote.changePercent,
            observedMs: Math.trunc((row.quote.observedUs ?? frame.observedUs) / 1000),
            currency: row.currency ?? undefined
          }
        })
      }
    }
    this.books.set(book, rows)
    this.publish()
  }

  snapshot(scope: string, entries: WatchEntry[]) {
    const now = Date.now()
    const bySymbol = new Map<string, Point[]>()
    const index = (point: Point) => {
      if (point.expires <= now || (point.scope && point.scope !== scope)) {
        return
      }
      for (const name of point.symbols) {
        const points = bySymbol.get(name) ?? []
        points.push(point)
        bySymbol.set(name, points)
      }
    }
    this.charts.forEach(index)
    this.books.forEach((rows) => rows.forEach(index))
    const quotes: Record<string, WatchQuote> = {}
    for (const { id, asset, status } of entries) {
      if (status === 'missing' || status === 'changed') {
        continue
      }
      const candidate = asset.candidate
      const market = symbol(asset.market || candidate?.exchCode || '')
      const currency = symbol(asset.currency)
      for (const name of candidate ? [candidate.figi, candidate.ticker] : [asset.name]) {
        for (const point of bySymbol.get(symbol(name)) ?? []) {
          if (market && point.market && market !== point.market) {
            continue
          }
          const { quote } = point
          if (currency && quote.currency && currency !== quote.currency) {
            continue
          }
          if (!quotes[id] || quote.observedMs >= quotes[id].observedMs) {
            quotes[id] = quote
          }
        }
        if (quotes[id]) {
          break
        }
      }
    }
    return { version: this.version, quotes }
  }
}
