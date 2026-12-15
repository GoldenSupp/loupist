import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { portfolioContracts } from '../portfolio/contracts'

const id = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/))
const text = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine((s) => s.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(s))
)
export const position = lazyZodSchema(() => {
  const { decimal, valuation, currency, quote } = portfolioContracts()
  return z
    .strictObject({
      positionId: text,
      name: text,
      unit: text,
      quantity: decimal,
      assetId: text.nullish().default(null),
      market: text.nullish().default(null),
      currency: currency.optional().default(null),
      isCash: z.boolean().default(false),
      valuation: valuation.nullish().default(null),
      costBasis: valuation.nullish().default(null),
      unrealizedPnl: valuation.nullish().default(null),
      quote: quote.optional()
    })
    .refine((row) => !row.isCash || !!row.currency)
})
export const portfolioFrame = lazyZodSchema(() => {
  const header = {
    schema: z.literal('portfolio.v1'),
    book: id,
    stream: id,
    seq: z.int().positive(),
    baseRevision: z.int().nonnegative(),
    observedUs: z
      .int()
      .nonnegative()
      .refine((time) => time <= (Date.now() + 300_000) * 1000, 'future_observation')
  }
  const rows = z.array(position).max(1024)
  return z
    .discriminatedUnion('kind', [
      z.strictObject({
        ...header,
        kind: z.literal('snapshot'),
        complete: z.literal(true),
        holdings: rows
      }),
      z.strictObject({
        ...header,
        kind: z.literal('delta'),
        upserts: rows,
        removed: z.array(text).max(1024)
      })
    ])
    .refine((frame) => {
      const entries = frame.kind === 'snapshot' ? frame.holdings : frame.upserts
      const keys = entries.map((row) => row.positionId)
      if (frame.kind === 'delta') {
        keys.push(...frame.removed)
      }
      return (
        keys.length <= 1024 &&
        new Set(keys).size === keys.length &&
        entries.every(
          (row) =>
            (row.quote?.observedUs ?? 0) <= frame.observedUs &&
            [row.valuation, row.costBasis, row.unrealizedPnl].every(
              (m) => !m || m.observedUs <= frame.observedUs
            )
        )
      )
    })
})
export type Position = z.infer<typeof position>
export type PortfolioFrame = z.infer<typeof portfolioFrame>
export const PortfolioParams = lazyZodSchema(() => {
  const base = { selector: z.string().min(1).max(4096), requestId: id }
  return z.discriminatedUnion('action', [
    z.strictObject({
      ...base,
      action: z.literal('list'),
      book: id.optional(),
      pending: z.boolean().optional()
    }),
    z.strictObject({
      ...base,
      action: z.enum(['propose', 'ingest', 'stream']),
      frame: portfolioFrame
    }),
    z.strictObject({
      ...base,
      action: z.literal('apply'),
      proposalId: z.uuid(),
      expectedRevision: z.int().nonnegative()
    }),
    z.strictObject({ ...base, action: z.literal('discard'), proposalId: z.uuid() }),
    z.strictObject({
      ...base,
      action: z.literal('create'),
      book: id,
      name: text.optional(),
      mode: portfolioContracts().mode
    }),
    z.strictObject({
      ...base,
      action: z.literal('rename'),
      book: id,
      name: text,
      expectedRevision: z.int().positive().optional()
    }),
    z.strictObject({
      ...base,
      action: z.enum(['delete', 'undo']),
      book: id,
      expectedRevision: z.int().positive().optional()
    }),
    z.strictObject({
      ...base,
      action: z.literal('history'),
      book: id,
      limit: z.int().positive().max(100).optional(),
      beforeRevision: z.int().positive().optional()
    }),
    z.strictObject({ ...base, action: z.literal('summary'), book: id.optional() })
  ])
})
export type PortfolioRequest = z.infer<typeof PortfolioParams>
export const KnowledgeParams = lazyZodSchema(() => {
  const base = { selector: z.string().min(1).max(4096), requestId: id }
  const page = { cursor: z.int().nonnegative().optional(), source: id.optional() }
  return z.discriminatedUnion('action', [
    z.strictObject({ ...base, action: z.literal('sources') }),
    z.strictObject({
      ...base,
      action: z.literal('ingest'),
      input: z
        .string()
        .min(1)
        .max(1048576)
        .refine((s) => s.isWellFormed() && new TextEncoder().encode(s).length <= 1048576),
      source: id.optional()
    }),
    z.strictObject({
      ...base,
      action: z.literal('setRank'),
      source: id,
      rank: z.union([z.literal(15), z.literal(30), z.literal(40)])
    }),
    z.strictObject({ ...base, action: z.enum(['previewImport', 'discardImport']), ref: z.uuid() }),
    z.strictObject({
      ...base,
      action: z.literal('approveImport'),
      ref: z.uuid(),
      review: z.string().regex(/^[0-9a-f]{64}$/)
    }),
    z.strictObject({
      ...base,
      action: z.literal('connect'),
      preset: z.enum(['markdown', 'obsidian', 'obsidian-mcp', 'neo4j', 'rag', 'notion', 'mcp'])
    }),
    z.strictObject({ ...base, action: z.literal('disconnect'), source: id }),
    z.strictObject({ ...base, action: z.literal('browse'), ...page }),
    z.strictObject({ ...base, action: z.literal('search'), ...page, query: text }),
    z.strictObject({
      ...base,
      action: z.enum(['read', 'cite']),
      source: id.optional(),
      ref: z.string().min(1).max(4096),
      revision: id.optional(),
      lines: z
        .string()
        .regex(/^[1-9]\d{0,7}-[1-9]\d{0,7}$/)
        .optional()
    }),
    z.strictObject({
      ...base,
      action: z.enum(['world', 'lens']),
      verb: z.enum([
        'list',
        'show',
        'history',
        'graph',
        'search',
        'paths',
        'compare',
        'evaluate',
        'models',
        'status',
        'configure',
        'propose',
        'apply',
        'discard',
        'extract',
        'cancel',
        'withdraw'
      ]),
      ref: id.optional(),
      expectedRevision: z.int().nonnegative().optional(),
      input: z.string().min(1).max(16384).optional(),
      agent: id.optional(),
      model: text.optional(),
      mode: z.enum(['neighborhood', 'ppr', 'paths', 'compare']).optional(),
      query: text.optional(),
      from: text.optional(),
      to: text.optional(),
      communityId: z
        .string()
        .regex(/^c-[0-9a-f]{64}$/)
        .optional(),
      asOf: z.iso.datetime({ offset: true }).optional(),
      validAt: z.iso.datetime({ offset: true }).optional(),
      cursor: page.cursor,
      generation: z.int().positive().optional(),
      limit: z.int().min(1).max(150).optional(),
      hops: z.int().min(1).max(8).optional()
    })
  ])
})
export type KnowledgeRequest = z.infer<typeof KnowledgeParams>
