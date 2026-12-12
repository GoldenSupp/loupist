import { createHash, randomUUID } from 'node:crypto'
import * as z from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { portfolioContracts, type PortfolioScope } from '../../../shared/portfolio/contracts'
import {
  PAPER_POSITION_LIMIT,
  validFieldLabel,
  type PortfolioTarget
} from '../../../shared/portfolio/desktop'
import type { PortfolioView } from '../../../shared/portfolio/portfolio'
import type { SavedRequest, SavedReview } from '../../../shared/portfolio/saved'

export const savedBook = lazyZodSchema(() => {
  const label = z.string().max(160).refine(validFieldLabel)
  const row = z.strictObject({
    reference: z
      .strictObject({
        rowId: z.uuid(),
        selection: z.strictObject({
          source: z.literal('openfigi'),
          id: z.string().regex(/^[A-Z0-9]{12}$/),
          revision: z.string().regex(/^[a-f0-9]{64}$/),
          scope: z.string().regex(/^[a-f0-9]{64}$/),
          name: z.string().refine(validFieldLabel),
          ticker: z.string().refine(validFieldLabel).nullable(),
          market: z.string().refine(validFieldLabel).nullable(),
          unit: z.null(),
          currency: z.string().refine(validFieldLabel).nullable(),
          stale: z.literal(false)
        })
      })
      .optional(),
    positionId: z.uuid(),
    name: label,
    unit: label,
    quantity: z
      .string()
      .max(130)
      .regex(/^-?[0-9]+(?:\.[0-9]+)?$/)
      .refine((s) => s.replace(/[-.]/g, '').length <= 128),
    revision: z.int().positive(),
    observedUs: portfolioContracts().time
  })
  return z
    .strictObject({
      version: z.literal(1),
      scope: z.string().regex(/^[0-9a-f]{64}$/),
      revision: z.int().nonnegative(),
      changedUs: portfolioContracts().time,
      rows: z.array(row).max(PAPER_POSITION_LIMIT)
    })
    .refine(
      ({ rows, revision, changedUs }) =>
        new Set(rows.map((r) => r.positionId)).size === rows.length &&
        new Set(rows.map((r) => r.revision)).size === rows.length &&
        rows.every((r) => r.revision <= revision && r.observedUs <= changedUs) &&
        (revision > 0 || changedUs === 0)
    )
})

export type SavedBook = z.infer<typeof savedBook>
type Row = SavedBook['rows'][number]
export type SavedOperation = { scope: string; commit?: { expected: string; next: SavedBook } }

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function savedScope(target: PortfolioTarget): PortfolioScope {
  const { viewer, kind, owner, workspace, instance, sessionId } = target
  return portfolioContracts().scope.parse({
    viewer,
    kind,
    owner,
    workspace,
    instance,
    sessionId,
    host: 'local',
    mode: 'live',
    accountId: null,
    origin: 'conversation',
    sourceId: 'saved-manual',
    routeId: 'desktop',
    grantId: randomUUID(),
    stream: randomUUID()
  })
}

function observation(revision: number, observedUs: number) {
  return {
    object: {
      sourceId: 'saved-manual',
      objectId: 'holdings',
      revision: String(revision),
      representation: 'manual'
    },
    revision,
    observedUs
  }
}

function holding({ positionId, name, unit, quantity, revision, observedUs }: Row) {
  return portfolioContracts().statement.parse({
    object: observation(revision, observedUs).object,
    observedUs,
    baseRevision: revision - 1,
    text: [name, quantity, unit].join('\n'),
    intent: 'current',
    holdings: [
      {
        positionId,
        name,
        unit,
        quantity: { value: quantity, scale: quantity.split('.')[1]?.length ?? 0 },
        assetId: null,
        market: null,
        currency: null,
        valuation: null,
        unrealizedPnl: null
      }
    ]
  }).holdings[0]
}

export function savedView(scope: PortfolioScope, book: SavedBook): PortfolioView {
  return {
    scope,
    status: book.revision ? 'ready' : 'awaiting-confirmation',
    head: book.revision ? observation(book.revision, book.changedUs) : null,
    positions: book.rows.map((row) => ({
      holding: holding(row),
      observation: observation(row.revision, row.observedUs),
      valuationStatus: 'missing',
      unrealizedPnlStatus: 'missing'
    }))
  }
}

export function proposeChange(
  book: SavedBook,
  command: Extract<SavedRequest, { action: 'review' | 'remove' }>,
  observedUs: number
): { review: SavedReview; operation: SavedOperation } {
  const id = command.action === 'remove' ? command.positionId : command.entry.replaceId
  const index = book.rows.findIndex((r) => r.positionId === id)
  if (command.revision !== book.revision || (id && index === -1) || observedUs < book.changedUs) {
    throw new Error('stale')
  }
  const revision = book.revision + 1
  const rows = book.rows.slice()
  const before = index === -1 ? null : holding(rows[index])
  let after: SavedReview['after'] = null
  if (command.action === 'remove') {
    rows.splice(index, 1)
  } else {
    const { name, unit, quantity } = command.entry
    const row = { positionId: id ?? randomUUID(), name, unit, quantity, revision, observedUs }
    after = holding(row)
    rows[index === -1 ? rows.length : index] = row
  }
  const next = savedBook.parse({ ...book, rows, revision, changedUs: observedUs })
  return {
    review: { reviewId: randomUUID(), before, after },
    operation: { scope: book.scope, commit: { expected: digest(book), next } }
  }
}
