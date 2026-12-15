import * as z from 'zod'

function buildContracts() {
  const text = z
    .string()
    .max(2048)
    .refine((s) => s.trim().length > 0)
  const id = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/)
  const time = z.int().nonnegative()
  const mode = z.enum(['paper', 'live'])
  const scope = z
    .strictObject({
      viewer: text,
      host: z.union([
        z.literal('local'),
        z.templateLiteral(['ssh:', z.string().min(1)]),
        z.templateLiteral(['runtime:', z.string().min(1)])
      ]),
      kind: z.enum(['project', 'bot']),
      owner: text,
      workspace: text,
      instance: text.optional(),
      sessionId: text,
      accountId: text.nullable(),
      mode,
      sourceId: id,
      routeId: id,
      grantId: text,
      stream: id,
      origin: z.enum(['conversation', 'tool'])
    })
    .refine((s) => s.origin === 'conversation' || s.accountId !== null)
    .readonly()

  const decimal = z
    .strictObject({
      value: z
        .string()
        .max(130)
        .regex(/^-?[0-9]+(?:\.[0-9]+)?$/),
      scale: z.int().min(0).max(127)
    })
    .refine(
      ({ value, scale }) =>
        value.replace(/[-.]/g, '').length <= 128 && (value.split('.')[1]?.length ?? 0) === scale
    )
    .readonly()
  const currency = z
    .string()
    .regex(/^[A-Z][A-Z0-9]{2,15}$/)
    .nullable()
  const valuation = z
    .strictObject({
      amount: decimal,
      unit: text,
      currency,
      observedUs: time
    })
    .readonly()
  const quote = z
    .strictObject({
      price: z.number(),
      changePercent: z.number().optional(),
      observedUs: time.optional()
    })
    .readonly()
  const holding = z
    .strictObject({
      positionId: text,
      assetId: z
        .string()
        .regex(/^[0-9a-f]{32}$/)
        .nullable(),
      name: text,
      market: text.nullable(),
      currency,
      quantity: decimal,
      unit: text,
      valuation: valuation.nullable(),
      quote: quote.optional(),
      unrealizedPnl: valuation.nullish(),
      isCash: z.boolean().optional()
    })
    .readonly()

  function validObservationTimes(rows: readonly z.infer<typeof holding>[], observedUs: number) {
    return rows.every(
      (row) =>
        (!row.unrealizedPnl || row.unrealizedPnl.observedUs <= observedUs) &&
        (row.quote?.observedUs ?? 0) <= observedUs
    )
  }

  const observation = {
    object: z
      .strictObject({ sourceId: id, objectId: id, revision: id, representation: id })
      .readonly(),
    observedUs: time
  }
  const statement = z
    .strictObject({
      ...observation,
      baseRevision: z.int().nonnegative(),
      text: z
        .string()
        .max(65536)
        .refine((s) => s.trim().length > 0),
      intent: z.enum(['current', 'change', 'hypothetical', 'unclear']),
      holdings: z.array(holding).readonly()
    })
    .refine(({ holdings, observedUs }) => validObservationTimes(holdings, observedUs))
    .readonly()

  const envelope = {
    ...observation,
    grantId: text,
    accountId: text,
    mode,
    stream: id,
    revision: z.int().positive()
  }
  const frame = z
    .discriminatedUnion('kind', [
      z.strictObject({
        ...envelope,
        kind: z.literal('snapshot'),
        complete: z.literal(true),
        holdings: z.array(holding)
      }),
      z.strictObject({
        ...envelope,
        kind: z.literal('delta'),
        baseRevision: z.int().nonnegative(),
        upserts: z.array(holding),
        removed: z.array(text)
      })
    ])
    .refine((value) =>
      validObservationTimes(
        value.kind === 'snapshot' ? value.holdings : value.upserts,
        value.observedUs
      )
    )
  return { scope, statement, frame, time, decimal, valuation, currency, quote, mode }
}

let contracts: ReturnType<typeof buildContracts> | undefined

export function portfolioContracts() {
  return (contracts ??= buildContracts())
}

type Contracts = ReturnType<typeof buildContracts>
export type PortfolioScope = z.infer<Contracts['scope']>
export type HoldingStatement = z.infer<Contracts['statement']>
export type PortfolioFrame = z.infer<Contracts['frame']>
export type Holding = HoldingStatement['holdings'][number]
