import {
  portfolioContracts,
  type Holding,
  type HoldingStatement,
  type PortfolioScope
} from './contracts'

export type { Holding, HoldingStatement, PortfolioFrame, PortfolioScope } from './contracts'

export type HoldingReview = Readonly<{ scope: PortfolioScope; statement: HoldingStatement }>

type Observation = Readonly<Pick<HoldingStatement, 'observedUs' | 'object'> & { revision: number }>
type Position = Readonly<{ holding: Holding; observation: Observation }>
type AmountStatus = 'missing' | 'unknown-currency' | 'stale' | 'current'

export type PortfolioView = {
  scope: PortfolioScope
  status: 'ready' | 'awaiting-confirmation' | 'awaiting-snapshot' | 'needs-snapshot'
  head: Observation | null
  positions: (Position & { valuationStatus: AmountStatus; unrealizedPnlStatus: AmountStatus })[]
}

export type PortfolioResult =
  | 'applied'
  | 'duplicate'
  | 'denied'
  | 'invalid'
  | 'stale'
  | 'conflict'
  | 'needs-snapshot'

function amountStatus(
  value: Holding['valuation'] | undefined,
  nowUs: number,
  maxAgeUs: number,
  currencies: ReadonlySet<string>
): AmountStatus {
  if (!value) {
    return 'missing'
  }
  if (value.currency === null || !currencies.has(value.currency)) {
    return 'unknown-currency'
  }
  return nowUs - value.observedUs > maxAgeUs ? 'stale' : 'current'
}

function validChanges(holdings: readonly Holding[], removed: string[], observedUs: number) {
  const keys = new Set(removed)
  if (keys.size !== removed.length) {
    return false
  }
  for (const holding of holdings) {
    if (
      keys.has(holding.positionId) ||
      (holding.valuation && holding.valuation.observedUs > observedUs)
    ) {
      return false
    }
    keys.add(holding.positionId)
  }
  return true
}

// One verified source grant owns one stream. The caller resolves the active scope at each use.
export function createPortfolio(
  binding: PortfolioScope,
  signal: AbortSignal,
  knownCurrencies: readonly string[] = []
) {
  const contracts = portfolioContracts()
  const currencies = new Set(knownCurrencies)
  const scope = contracts.scope.parse(binding)
  const key = JSON.stringify(scope)
  let pending: HoldingReview | null = null
  let head: Observation | null = null
  let lastFrame: string | undefined
  let recovery: { revision: number; observedUs: number } | null = null
  const positions = new Map<string, Position>()
  const originals = new Set<string>()

  function revoke() {
    pending = null
    head = null
    recovery = null
    lastFrame = undefined
    positions.clear()
    originals.clear()
  }
  signal.addEventListener('abort', revoke, { once: true })

  function authorized(current: PortfolioScope) {
    const parsed = contracts.scope.safeParse(current)
    return !signal.aborted && parsed.success && JSON.stringify(parsed.data) === key
  }

  function publish(observation: Observation, holdings: readonly Holding[]) {
    head = Object.freeze(observation)
    originals.add(JSON.stringify(head.object))
    for (const holding of holdings) {
      positions.set(holding.positionId, { holding, observation: head })
    }
  }

  function draft(current: PortfolioScope, input: unknown, nowUs: number): HoldingReview | null {
    if (!authorized(current) || scope.origin !== 'conversation') {
      return null
    }
    pending = null
    const parsed = contracts.statement.safeParse(input)
    if (!parsed.success || !contracts.time.safeParse(nowUs).success) {
      return null
    }
    const statement = parsed.data
    if (
      statement.object.sourceId !== scope.sourceId ||
      statement.baseRevision !== (head?.revision ?? 0) ||
      statement.observedUs > nowUs ||
      !validChanges(statement.holdings, [], statement.observedUs)
    ) {
      return null
    }
    pending = Object.freeze({ scope, statement })
    return pending
  }

  function discard(current: PortfolioScope, review: HoldingReview) {
    if (authorized(current) && pending === review) {
      pending = null
    }
  }

  function confirm(current: PortfolioScope, review: HoldingReview): PortfolioResult {
    if (!authorized(current) || !pending || pending !== review) {
      return 'denied'
    }
    const { statement } = pending
    pending = null
    const { intent, holdings, object, observedUs, baseRevision } = statement
    if (intent !== 'current' || holdings.length === 0) {
      return 'invalid'
    }
    if (baseRevision !== (head?.revision ?? 0) || observedUs < (head?.observedUs ?? 0)) {
      return 'stale'
    }
    if (originals.has(JSON.stringify(object))) {
      return 'conflict'
    }
    publish({ object, observedUs, revision: baseRevision + 1 }, holdings)
    return 'applied'
  }

  function requireSnapshot(revision: number, observedUs: number) {
    recovery = {
      revision: Math.max(recovery?.revision ?? 0, revision),
      observedUs: Math.max(recovery?.observedUs ?? 0, observedUs)
    }
  }

  function disconnect(current: PortfolioScope) {
    if (authorized(current) && scope.origin === 'tool') {
      requireSnapshot((head?.revision ?? 0) + 1, head?.observedUs ?? 0)
    }
  }

  function ingest(current: PortfolioScope, input: unknown, nowUs: number): PortfolioResult {
    if (!authorized(current) || scope.origin !== 'tool') {
      return 'denied'
    }
    const parsed = contracts.frame.safeParse(input)
    if (!parsed.success || !contracts.time.safeParse(nowUs).success) {
      return 'invalid'
    }
    const frame = parsed.data
    const { revision, object, observedUs } = frame
    if (
      frame.grantId !== scope.grantId ||
      frame.accountId !== scope.accountId ||
      frame.mode !== scope.mode ||
      frame.stream !== scope.stream ||
      object.sourceId !== scope.sourceId
    ) {
      return 'denied'
    }
    const previous = head?.revision ?? 0
    if (revision < previous) {
      return 'stale'
    }
    const snapshot = frame.kind === 'snapshot'
    const holdings = snapshot ? frame.holdings : frame.upserts
    const removed = snapshot ? [] : frame.removed
    if (observedUs > nowUs || !validChanges(holdings, removed, observedUs)) {
      return 'invalid'
    }
    const encoded = JSON.stringify(frame)
    if (revision === previous) {
      if (encoded === lastFrame) {
        return 'duplicate'
      }
      requireSnapshot(previous + 1, observedUs)
      return 'conflict'
    }
    if (observedUs < (head?.observedUs ?? 0)) {
      requireSnapshot(revision, observedUs)
      return 'stale'
    }
    if (originals.has(JSON.stringify(object))) {
      requireSnapshot(revision, observedUs)
      return 'conflict'
    }
    if (
      (recovery &&
        (!snapshot || revision < recovery.revision || observedUs < recovery.observedUs)) ||
      (!snapshot &&
        (!head ||
          frame.baseRevision !== previous ||
          revision !== previous + 1 ||
          removed.some((id) => !positions.has(id))))
    ) {
      requireSnapshot(revision, observedUs)
      return 'needs-snapshot'
    }

    if (snapshot) {
      positions.clear()
    }
    for (const id of removed) {
      positions.delete(id)
    }
    publish({ object, observedUs, revision }, holdings)
    lastFrame = encoded
    recovery = null
    return 'applied'
  }

  function read(current: PortfolioScope, nowUs: number, maxAgeUs: number): PortfolioView | null {
    if (
      !authorized(current) ||
      !contracts.time.safeParse(nowUs).success ||
      !contracts.time.safeParse(maxAgeUs).success ||
      nowUs < (head?.observedUs ?? 0)
    ) {
      return null
    }
    let status: PortfolioView['status'] = 'ready'
    if (recovery) {
      status = 'needs-snapshot'
    } else if (!head) {
      status = scope.origin === 'tool' ? 'awaiting-snapshot' : 'awaiting-confirmation'
    }
    return {
      scope,
      status,
      head,
      positions:
        status === 'ready'
          ? Array.from(positions.values(), (position) => ({
              ...position,
              valuationStatus: amountStatus(
                position.holding.valuation,
                nowUs,
                maxAgeUs,
                currencies
              ),
              unrealizedPnlStatus: amountStatus(
                position.holding.unrealizedPnl,
                nowUs,
                maxAgeUs,
                currencies
              )
            }))
          : []
    }
  }

  return { draft, discard, confirm, ingest, disconnect, read }
}
