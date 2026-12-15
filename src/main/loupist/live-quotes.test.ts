import { expect, it } from 'vitest'
import type { WatchEntry } from '../../shared/desktop-assets'
import { PortfolioParams } from '../../shared/rpc-contract/loupist-params'
import { ChartStore } from './chart-store'
import { LiveQuotes } from './live-quotes'

it('isolates same-symbol quotes by listing and workspace when the feed has no market or currency', () => {
  const entries: WatchEntry[] = [
    { id: 'a', status: 'manual', asset: { name: 'XYZ', market: 'M1', currency: 'USD' } },
    { id: 'b', status: 'manual', asset: { name: 'XYZ', market: 'M2', currency: 'KRW' } }
  ]
  const charts = new ChartStore(':memory:')
  const prices = new LiveQuotes(() => {})
  function tick(objectId: string, price: number) {
    const { state } = charts.run(
      'one',
      {
        objectId,
        selector: 'id:one',
        command: {
          action: 'stream',
          streamId: 'source',
          seq: 1,
          frames: [{ type: 'tick', atMs: 1000, price }]
        }
      },
      'agent'
    )
    prices.chart('one', state!)
  }
  try {
    tick('XYZ', 7)
    expect(prices.snapshot('one', entries).quotes).toEqual({})
    tick('watch:b', 23)
    expect(prices.snapshot('one', entries).quotes).toEqual({
      b: { source: 'chart', observedMs: 1000, price: 23, currency: 'KRW' }
    })
    expect(prices.snapshot('two', entries).quotes).toEqual({})
  } finally {
    prices.clear()
    charts.close()
  }
})

it('does not let portfolio row order choose a denomination for an unqualified watch', () => {
  const prices = new LiveQuotes(() => {})
  const holding = (market: string, currency: string, price: number) => ({
    positionId: market,
    name: 'XYZ',
    market,
    currency,
    unit: 'shares',
    quantity: { value: '1', scale: 0 },
    quote: { price }
  })
  const holdings = [holding('M1', 'USD', 7), holding('M2', 'KRW', 23)]
  const entry: WatchEntry = {
    id: 'a',
    status: 'manual',
    asset: { name: 'XYZ', market: '', currency: '' }
  }
  try {
    for (const rows of [holdings, holdings.toReversed()]) {
      const req = PortfolioParams.parse({
        selector: 'id:one',
        requestId: 'sync',
        action: 'stream',
        frame: {
          schema: 'portfolio.v1',
          book: 'first',
          stream: 'api',
          seq: 1,
          baseRevision: 0,
          observedUs: 1000000,
          kind: 'snapshot',
          complete: true,
          holdings: rows
        }
      })
      prices.portfolio(req, {
        objectRef: 'first',
        mode: 'live',
        requestId: 'sync',
        status: 'committed',
        revision: 1,
        cursor: 1
      })
      expect(prices.snapshot('one', [entry]).quotes).toEqual({})
      expect(
        prices.snapshot('one', [
          { ...entry, asset: { ...entry.asset, market: 'M2', currency: 'KRW' } }
        ]).quotes.a?.price
      ).toBe(23)
    }
  } finally {
    prices.clear()
  }
})

it('resolves live prices by listing before comparing timestamps across books', () => {
  const prices = new LiveQuotes(() => {})
  const entry: WatchEntry = {
    id: 'a',
    status: 'manual',
    asset: { name: 'XYZ', market: 'LN', currency: '' }
  }
  function publish(book: string, assetId: string | undefined, currency: string, price: number) {
    const request = PortfolioParams.parse({
      selector: 'id:one',
      requestId: book,
      action: 'stream',
      frame: {
        schema: 'portfolio.v1',
        book,
        stream: 'api',
        seq: 1,
        baseRevision: 0,
        observedUs: book === 'fallback' ? 2000000 : 1000000,
        kind: 'snapshot',
        complete: true,
        holdings: [
          {
            positionId: 'position',
            assetId,
            name: 'XYZ',
            market: 'LN',
            currency,
            unit: 'shares',
            quantity: { value: '1', scale: 0 },
            quote: { price }
          }
        ]
      }
    })
    prices.portfolio(request, {
      objectRef: book,
      mode: 'live',
      requestId: book,
      status: 'committed',
      revision: 1,
      cursor: 1
    })
  }
  try {
    publish('exact', 'watch:a', 'GBP', 1.2)
    publish('fallback', undefined, 'GBX', 120)
    expect(prices.snapshot('one', [entry]).quotes.a).toMatchObject({ currency: 'GBP', price: 1.2 })
    publish('conflict', 'watch:a', 'GBX', 120)
    expect(prices.snapshot('one', [entry]).quotes).toEqual({})
    const alias = { ...entry, asset: { ...entry.asset, name: 'watch:a' }, id: 'b' }
    expect(prices.snapshot('one', [alias]).quotes).toEqual({})
  } finally {
    prices.clear()
  }
})
