import { isAgentSessionId } from '../../../shared/agent-session/identity/agent-session-id'
import { isStructuredTab } from '../../../shared/agent-session/view/structured-agent-session-tab'
import {
  canonicalExecutionHostId,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { portfolioContracts } from '../../../shared/portfolio/contracts'
import {
  createPortfolio,
  type HoldingReview,
  type HoldingStatement,
  type PortfolioFrame,
  type PortfolioResult,
  type PortfolioView,
  type PortfolioScope
} from '../../../shared/portfolio/portfolio'

export type PortfolioGrant = Readonly<{ scope: PortfolioScope; signal: AbortSignal }>

type Session = Pick<PortfolioScope, 'viewer' | 'kind' | 'owner' | 'instance'> & {
  contentType: string
  agentSessionAgent: string
  entityId: string
  executionHostId: ExecutionHostId
  worktreeId: string
}

// Resolve independently from the active host catalog, unique owned session and permitted source.
export type PortfolioAuthority = {
  grant: PortfolioGrant
  catalogHost: ExecutionHostId
  session: Session
  source: Pick<
    PortfolioScope,
    'sourceId' | 'routeId' | 'origin' | 'accountId' | 'mode' | 'stream' | 'grantId'
  >
}

// Only the authenticated callback supplies these bounds, even when decoding the body fails.
export type DeliveryReceipt = Readonly<{
  grant: PortfolioGrant
  revision: number
  observedUs: number
  authoritative: boolean
}>

export type PortfolioAdapter = {
  ingest(
    receipt: DeliveryReceipt,
    input: unknown,
    nowUs: number
  ): PortfolioResult | 'rotate-required'
  rotate(next: PortfolioGrant): PortfolioAdapter | null
  revoke(): void
  disconnect(): void
  read(nowUs: number, maxAgeUs: number): PortfolioView | null
  draft(statement: HoldingStatement, nowUs: number): HoldingReview | null
  decide(review: HoldingReview, decision: 'confirm' | 'discard'): PortfolioResult
}

function matches(scope: PortfolioScope, active: PortfolioAuthority) {
  const { session, source, catalogHost } = active
  const host = parseRoutableExecutionHostId(scope.host)
  return (
    host !== null &&
    scope.host.isWellFormed() &&
    canonicalExecutionHostId(scope.host) === scope.host &&
    catalogHost === scope.host &&
    (host.kind !== 'ssh' || host.targetId.trim() !== '') &&
    (host.kind !== 'runtime' || host.environmentId.trim() !== '') &&
    !!session &&
    !!source &&
    isStructuredTab(session) &&
    isAgentSessionId(session.entityId) &&
    session.entityId === scope.sessionId &&
    session.executionHostId === scope.host &&
    session.worktreeId === scope.workspace &&
    session.viewer === scope.viewer &&
    session.kind === scope.kind &&
    session.owner === scope.owner &&
    session.instance === scope.instance &&
    source.sourceId === scope.sourceId &&
    source.routeId === scope.routeId &&
    source.origin === scope.origin &&
    source.accountId === scope.accountId &&
    source.mode === scope.mode &&
    source.stream === scope.stream &&
    source.grantId === scope.grantId
  )
}

// The shared book returns stale before checking row consistency on older revisions.
function validReplay(frame: PortfolioFrame) {
  const removed = frame.kind === 'delta' ? frame.removed : []
  const rows = frame.kind === 'delta' ? frame.upserts : frame.holdings
  const ids = new Set(removed)
  if (ids.size !== removed.length) {
    return false
  }
  for (const row of rows) {
    if (ids.has(row.positionId) || (row.valuation && row.valuation.observedUs > frame.observedUs)) {
      return false
    }
    ids.add(row.positionId)
  }
  return true
}

export function createPortfolioAdapter(
  grant: PortfolioGrant,
  resolve: () => PortfolioAuthority | null,
  currencies: readonly string[] = []
): PortfolioAdapter | null {
  return bindPortfolio(grant, resolve, currencies, undefined)
}

function bindPortfolio(
  grant: PortfolioGrant,
  resolve: () => PortfolioAuthority | null,
  currencies: readonly string[],
  selectedAgent: string | undefined
): PortfolioAdapter | null {
  const contracts = portfolioContracts()
  const parsed = contracts.scope.safeParse(grant.scope)
  if (!parsed.success) {
    return null
  }
  const scope = parsed.data
  const { signal } = grant
  const lifetime = new AbortController()
  let agent = selectedAgent
  let rotationPending = false
  function revoke() {
    rotationPending = false
    lifetime.abort()
    signal.removeEventListener('abort', revoke)
  }
  function authorized() {
    if (lifetime.signal.aborted) {
      return false
    }
    let active: PortfolioAuthority | null
    try {
      active = resolve()
    } catch {
      revoke()
      return false
    }
    const current = contracts.scope.safeParse(grant.scope)
    if (
      !active ||
      active.grant !== grant ||
      grant.signal !== signal ||
      signal.aborted ||
      !current.success ||
      JSON.stringify(current.data) !== JSON.stringify(scope) ||
      !matches(scope, active) ||
      (agent !== undefined && agent !== active.session.agentSessionAgent)
    ) {
      revoke()
      return false
    }
    agent = active.session.agentSessionAgent
    return true
  }
  if (!authorized()) {
    return null
  }
  signal.addEventListener('abort', revoke, { once: true })
  const book = createPortfolio(scope, lifetime.signal, currencies)
  let headObservedUs = 0
  let floor: { revision: number; observedUs: number } | null = null

  function ingest(
    receipt: DeliveryReceipt,
    input: unknown,
    nowUs: number
  ): PortfolioResult | 'rotate-required' {
    if (receipt.grant !== grant || scope.origin !== 'tool' || !authorized()) {
      return 'denied'
    }
    const { revision, observedUs, authoritative } = receipt
    if (
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      revision >= Number.MAX_SAFE_INTEGER ||
      !contracts.time.safeParse(observedUs).success ||
      !contracts.time.safeParse(nowUs).success ||
      observedUs > nowUs
    ) {
      revoke()
      rotationPending = true
      return 'rotate-required'
    }

    function failed(result: PortfolioResult) {
      floor = {
        revision: Math.max(floor?.revision ?? 0, revision),
        observedUs: Math.max(floor?.observedUs ?? 0, observedUs)
      }
      book.disconnect(scope)
      return result
    }

    if (floor && (revision < floor.revision || observedUs < floor.observedUs)) {
      return failed('needs-snapshot')
    }
    if (!input || typeof input !== 'object' || Array.isArray(input) || 'grantId' in input) {
      return failed('invalid')
    }
    const frame = contracts.frame.safeParse({ ...input, grantId: scope.grantId })
    if (
      !frame.success ||
      frame.data.revision !== revision ||
      frame.data.observedUs !== observedUs
    ) {
      return failed('invalid')
    }
    if (
      authoritative !== (frame.data.kind === 'snapshot') ||
      (floor && frame.data.kind !== 'snapshot')
    ) {
      return failed('needs-snapshot')
    }
    const result = book.ingest(scope, frame.data, nowUs)
    if (result === 'stale') {
      if (!validReplay(frame.data)) {
        return failed('invalid')
      }
      if (observedUs > headObservedUs) {
        return failed('needs-snapshot')
      }
    }
    if (result === 'applied') {
      headObservedUs = observedUs
      floor = null
    } else if (
      result === 'invalid' ||
      result === 'denied' ||
      result === 'needs-snapshot' ||
      result === 'conflict'
    ) {
      return failed(result)
    }
    return result
  }

  function rotate(next: PortfolioGrant) {
    if (
      !rotationPending ||
      signal.aborted ||
      next.signal === signal ||
      next.scope.grantId === scope.grantId ||
      next.scope.stream === scope.stream
    ) {
      return null
    }
    const replacement = contracts.scope.safeParse({
      ...next.scope,
      grantId: scope.grantId,
      stream: scope.stream
    })
    if (!replacement.success || JSON.stringify(replacement.data) !== JSON.stringify(scope)) {
      return null
    }
    const adapter = bindPortfolio(next, resolve, currencies, agent)
    if (adapter) {
      rotationPending = false
    }
    return adapter
  }

  return {
    ingest,
    rotate,
    revoke,
    disconnect() {
      if (authorized()) {
        book.disconnect(scope)
      }
    },
    read(nowUs, maxAgeUs) {
      return authorized() ? book.read(scope, nowUs, maxAgeUs) : null
    },
    draft(statement, nowUs) {
      return authorized() ? book.draft(scope, statement, nowUs) : null
    },
    decide(review, decision) {
      if (!authorized()) {
        return 'denied'
      }
      if (decision !== 'confirm') {
        book.discard(scope, review)
        return 'denied'
      }
      return book.confirm(scope, review)
    }
  }
}
