import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const intervals = ['1m', '5m', '15m', '1H', '4H', '1D', '1W', '1M'] as const
export const studies = ['MA', 'EMA', 'BOLL', 'VOL', 'MACD', 'RSI', 'KDJ'] as const
export const shapes = [
  'level',
  'ray',
  'trend',
  'zone',
  'text',
  'buy',
  'sell',
  'earnings',
  'news'
] as const
export const maxBars = 10000
export const ChartBarSchema = lazyZodSchema(() =>
  z
    .strictObject({
      timestamp: z.int().nonnegative().max(8640000000000000),
      open: z.number().nullable().optional(),
      high: z.number().nullable().optional(),
      low: z.number().nullable().optional(),
      close: z.number(),
      volume: z.number().nonnegative().nullable().optional()
    })
    .refine(
      ({ open, high, low, close }) =>
        (low == null || low <= Math.min(open ?? close, close)) &&
        (high == null || high >= Math.max(open ?? close, close)),
      'Open and close must fall within the supplied low and high'
    )
)

export const ChartParams = lazyZodSchema(() => {
  const stamp = z.int().nonnegative().max(8640000000000000)
  const label = z.string().trim().min(1).max(120)
  const point = z.strictObject({ timestamp: stamp, value: z.number() })
  const interval = z.enum(intervals)
  const event = z.strictObject({
    eventDate: z.iso.date(),
    publishedAt: z.string().max(40).nullable(),
    text: label
  })
  const frame = z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('tick'),
      atMs: stamp,
      price: z.number(),
      size: z.number().nonnegative().optional()
    }),
    z.strictObject({ type: z.literal('bar'), bar: ChartBarSchema }),
    z.strictObject({
      type: z.literal('correct'),
      bar: ChartBarSchema,
      baseRevision: z.int().nonnegative()
    }),
    z.strictObject({ type: z.enum(['heartbeat', 'reconnect']) })
  ])
  return z.strictObject({
    selector: z.string().min(1).max(4096),
    objectId: label,
    command: z.discriminatedUnion('action', [
      z.strictObject({
        action: z.literal('open'),
        revision: z.uuid().optional(),
        sessionId: label.optional()
      }),
      z.strictObject({ action: z.literal('list'), recoverLegacy: z.literal(true).optional() }),
      z.strictObject({ action: z.literal('read-selection'), revision: z.uuid().optional() }),
      z.strictObject({
        action: z.literal('select'),
        from: stamp,
        to: stamp,
        revision: z.int(),
        tf: interval
      }),
      z.strictObject({ action: z.literal('timeframe'), tf: interval }),
      z.strictObject({
        action: z.literal('indicator'),
        study: z.enum(studies),
        enabled: z.boolean()
      }),
      z
        .strictObject({
          action: z.literal('draw'),
          kind: z.enum(shapes),
          points: z.array(point).min(1).max(2),
          text: label.optional(),
          event: event.optional()
        })
        .refine(
          (d) => d.points.length === (d.kind === 'zone' || d.kind === 'trend' ? 2 : 1),
          'Incorrect anchor count'
        ),
      z.strictObject({ action: z.enum(['undo', 'clear', 'restart-replay']) }),
      z.strictObject({
        action: z.literal('load'),
        tf: interval,
        bars: z.array(ChartBarSchema).min(1).max(maxBars),
        source: z.string().trim().min(1).max(512),
        expectedCursor: z.int().nonnegative().optional(),
        events: z.array(event).max(128).optional()
      }),
      z.strictObject({
        action: z.literal('stream'),
        seq: z.int().positive(),
        streamId: label,
        frames: z.array(frame).min(1).max(256)
      })
    ])
  })
})
export type ChartRequest = z.infer<typeof ChartParams>
export type ChartCommand = ChartRequest['command']
export type ChartBar = z.infer<typeof ChartBarSchema>
export type Timeframe = (typeof intervals)[number]
export type Study = (typeof studies)[number]
export type Drawing = Extract<ChartCommand, { action: 'draw' }> & {
  author: 'agent' | 'user'
  id: string
}
export type ChartEvent = NonNullable<Extract<ChartCommand, { action: 'load' }>['events']>[number]
