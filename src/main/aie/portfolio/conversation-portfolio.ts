import type {
  ConversationPortfolio,
  ConversationSnapshot,
  PortfolioProposal
} from '../../../shared/portfolio/conversation'
import type { HoldingStatement, HoldingReview } from '../../../shared/portfolio/portfolio'
import {
  createPortfolioAdapter,
  type PortfolioAuthority,
  type PortfolioGrant
} from './portfolio-adapter'

type ActiveConversation = PortfolioAuthority & { paneTabId: string; sessionTabId: string }

export function createConversationPortfolio(
  grant: PortfolioGrant,
  resolve: () => ActiveConversation | null,
  nowUs: () => number
) {
  const { scope, signal } = grant
  if (scope.origin !== 'conversation' || scope.mode !== 'paper' || scope.accountId !== null) {
    return null
  }
  function active() {
    try {
      return resolve()
    } catch {
      return null
    }
  }
  const initial = active()
  if (
    initial?.grant !== grant ||
    !initial.session ||
    !initial.paneTabId ||
    !initial.sessionTabId ||
    initial.sessionTabId === initial.paneTabId
  ) {
    return null
  }
  const { paneTabId, sessionTabId } = initial
  const agent = initial.session.agentSessionAgent
  const bound = createPortfolioAdapter(grant, () => {
    const live = resolve()
    return live?.paneTabId === paneTabId &&
      live.sessionTabId === sessionTabId &&
      live.session.agentSessionAgent === agent
      ? live
      : null
  })
  const first = bound?.read(nowUs(), 0)
  if (!bound || !first) {
    bound?.revoke()
    return null
  }
  const adapter = bound
  const listeners = new Set<() => void>()
  const lifetime = new AbortController()
  let snapshot: ConversationSnapshot | null = { view: first, proposal: null, outcome: null }
  let pending: HoldingReview | null = null
  let sequence = 0

  function close() {
    if (!snapshot) {
      return
    }
    snapshot = null
    pending = null
    adapter.revoke()
    signal.removeEventListener('abort', close)
    lifetime.abort()
    listeners.forEach((notify) => notify())
    listeners.clear()
  }
  signal.addEventListener('abort', close, { once: true })

  function publish(proposal: PortfolioProposal | null, outcome: ConversationSnapshot['outcome']) {
    const view = adapter.read(nowUs(), 0)
    if (!view || !snapshot) {
      close()
      return
    }
    snapshot = Object.freeze({ view, proposal: proposal && Object.freeze(proposal), outcome })
    listeners.forEach((notify) => notify())
  }

  // Reserve before requesting a proposal so late deliveries cannot replace a newer review.
  function begin() {
    const ticket = ++sequence
    if (pending) {
      adapter.decide(pending, 'discard')
      pending = null
    }
    publish(null, null)
    let delivered = false
    return (statement: HoldingStatement) => {
      if (!snapshot || delivered || sequence !== ticket) {
        return
      }
      delivered = true
      const review = adapter.draft(statement, nowUs())
      const row = review?.statement.holdings[0]
      if (
        !review ||
        review.statement.intent !== 'current' ||
        review.statement.holdings.length !== 1 ||
        !row ||
        row.assetId !== null ||
        row.valuation ||
        row.unrealizedPnl ||
        review.statement.observedUs < (snapshot.view.head?.observedUs ?? 0)
      ) {
        if (review) {
          adapter.decide(review, 'discard')
        }
        publish(null, 'rejected')
        return
      }
      pending = review
      publish(
        {
          sequence: ticket,
          statement: review.statement,
          decide(action) {
            if (!snapshot || pending !== review || ticket !== sequence) {
              return
            }
            pending = null
            const result = adapter.decide(review, action)
            publish(
              null,
              action === 'discard' ? 'discarded' : result === 'applied' ? 'confirmed' : 'rejected'
            )
          }
        },
        null
      )
    }
  }

  const source: ConversationPortfolio = {
    current: first.scope,
    agent,
    paneTabId,
    sessionTabId,
    signal: lifetime.signal,
    getSnapshot: () => (snapshot && adapter.read(nowUs(), 0) ? snapshot : null),
    subscribe(notify) {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
        // Strict Mode resubscribes synchronously during its mount check.
        queueMicrotask(() => {
          if (!listeners.size) {
            close()
          }
        })
      }
    },
    close
  }
  return { source, begin }
}
