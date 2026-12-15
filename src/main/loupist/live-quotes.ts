import { isListingId, watchChartId } from '../../shared/watch-listing'
import type { ChartState } from '../../shared/chart'
import { replaySource } from '../../shared/chart-sample'
import type { WatchEntry, WatchQuote } from '../../shared/desktop-assets'
import type { PortfolioReceipt } from '../../shared/loupist/portfolio'
import type { PortfolioRequest } from '../../shared/rpc-contract/loupist-params'

type Point = {
  quote: WatchQuote
  expires: number
  market?: string
  listing: string
  explicit: boolean
}

function symbol(value: string) {
  return value.trim().toUpperCase()
}

function venue({ asset }: WatchEntry) {
  return symbol(asset.market || asset.candidate?.exchCode || '')
}

function uniqueListing(entries: WatchEntry[], point: Point) {
  const matches = entries.filter((entry) => {
    const market = venue(entry)
    const currency = symbol(entry.asset.currency)
    if (entries.length > 1 && !market && !currency) {
      return false
    }
    return (!market || market === point.market) && (!currency || currency === point.quote.currency)
  })
  return matches.length === 1 ? matches[0] : undefined
}

function resolvePrice(entry: WatchEntry, points: Point[], exact: boolean): WatchQuote | undefined {
  const market = venue(entry)
  const currency = symbol(entry.asset.currency)
  const venues = new Set<string | undefined>()
  const currencies = new Set<string | undefined>()
  let latest: WatchQuote | undefined
  let conflict = false
  for (const point of points) {
    const { quote } = point
    if (
      (market && point.market && market !== point.market) ||
      (currency && quote.currency && currency !== quote.currency)
    ) {
      continue
    }
    if (!exact || point.market) {
      venues.add(point.market)
    }
    if (!exact || quote.currency) {
      currencies.add(quote.currency)
    }
    if (!latest || quote.observedMs > latest.observedMs) {
      latest = quote
      conflict = false
    } else if (quote.observedMs === latest.observedMs) {
      if (quote.price !== latest.price) {
        conflict = true
      } else if (quote.source === 'chart') {
        latest = quote
      } else if (latest.source === 'portfolio' && latest.changePercent !== quote.changePercent) {
        latest = { ...latest, changePercent: undefined }
      }
    }
  }
  if (!latest || conflict || venues.size > 1 || currencies.size > 1) {
    return
  }
  return currency && !latest.currency ? { ...latest, currency } : latest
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
      listing: state.objectRef.id,
      explicit: true,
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
          listing: row.assetId || row.name,
          explicit: !!row.assetId,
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
    const byName = Map.groupBy(entries, ({ asset }) =>
      symbol(asset.candidate?.ticker || asset.name)
    )
    const byId = Map.groupBy(entries, watchChartId)
    const exact = new Map<WatchEntry, Point[]>()
    const fallback = new Map<WatchEntry, Point[]>()
    const add = (group: Map<WatchEntry, Point[]>, entry: WatchEntry, point: Point) => {
      const values = group.get(entry) ?? []
      values.push(point)
      group.set(entry, values)
    }
    for (const [id, rows] of byId) {
      const point = this.charts.get(JSON.stringify([scope, id]))
      if (point && point.expires > now && (isListingId(id) || byName.get(id)?.length === 1)) {
        rows.forEach((entry) => add(exact, entry, point))
      }
    }
    for (const rows of this.books.values()) {
      for (const point of rows.values()) {
        if (point.expires <= now) {
          continue
        }
        const name = symbol(point.listing)
        const identified = isListingId(name)
        const candidates = byName.get(name) ?? []
        const direct =
          point.explicit && (identified || candidates.length === 1)
            ? byId.get(point.listing)
            : undefined
        if (direct) {
          direct.forEach((entry) => add(exact, entry, point))
        } else if (!identified) {
          const row = uniqueListing(candidates, point)
          if (row) {
            add(fallback, row, point)
          }
        }
      }
    }
    const quotes: Record<string, WatchQuote> = {}
    for (const entry of entries) {
      if (entry.status === 'missing' || entry.status === 'changed') {
        continue
      }
      // Select by identity before comparing timestamps, including across live books.
      const points = exact.get(entry) ?? fallback.get(entry)
      const quote = points && resolvePrice(entry, points, exact.has(entry))
      if (quote) {
        quotes[entry.id] = quote
      }
    }
    return { version: this.version, quotes }
  }
}
