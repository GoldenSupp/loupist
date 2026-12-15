import { createHash, randomUUID } from 'node:crypto'
import {
  portfolioFrame,
  type PortfolioRequest,
  type PortfolioFrame
} from '../../../shared/rpc-contract/loupist-params'
import type {
  Book,
  Proposal,
  PortfolioReceipt,
  PortfolioSnapshot
} from '../../../shared/loupist/portfolio'
import { requireThat } from '../../aie/contract'
import type { Ledger } from './ledger'
import type { Authority } from './books'

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
function initial(book: string): Book {
  return { book, revision: 0, positions: [], observedUs: 0, seq: 0, stream: '', stale: false }
}
function preview(prior: Book, frame: PortfolioFrame, undo = false): Proposal {
  requireThat(frame.baseRevision === prior.revision, 'stale')
  const next = new Map(prior.positions.map((row) => [row.positionId, row]))
  if (frame.kind === 'snapshot') {
    next.clear()
    for (const row of frame.holdings) {
      next.set(row.positionId, row)
    }
  } else {
    for (const id of frame.removed) {
      requireThat(next.delete(id), 'unknown_position')
    }
    for (const row of frame.upserts) {
      next.set(row.positionId, row)
    }
  }
  requireThat(next.size <= 1024, 'too_many_positions')
  return {
    id: randomUUID(),
    frame,
    digest: digest(frame),
    before: prior.positions,
    after: [...next.values()],
    expires: Date.now() + 900000,
    undo
  }
}

export function transact(
  state: Ledger,
  req: PortfolioRequest,
  auth: Omit<Authority, 'current' | 'signal'>
) {
  const version = state.cursor
  const { requestId, action } = req
  const hash = digest({ ...req, selector: undefined })
  const old = state.receipt(requestId)
  if (req.action === 'list') {
    const result: PortfolioSnapshot = {
      books: state.books(req.book),
      superseded: state.superseded.filter((p) => !req.book || p.frame.book === req.book),
      pending: state.pending.filter((p) => !req.book || p.frame.book === req.book),
      cursor: version,
      receipt: old?.receipt
    }
    return result
  }
  if (old) {
    requireThat(old.hash === hash, 'request_conflict')
    return old.receipt
  }
  const pending =
    'proposalId' in req ? state.pending.find((p) => p.id === req.proposalId) : undefined
  const name =
    'frame' in req ? req.frame.book : req.action === 'undo' ? req.book : pending?.frame.book
  requireThat(name, 'unknown_proposal')
  const prior = state.books(name)[0] ?? initial(name)
  const receipt: PortfolioReceipt = {
    objectRef: name,
    requestId,
    cursor: version + 1,
    revision: prior.revision,
    status: 'proposed'
  }
  const save = (status: PortfolioReceipt['status']) => {
    receipt.status = status
    state.save(hash, receipt)
    return receipt
  }
  if (req.action === 'discard') {
    state.discard(req.proposalId)
    return save('discarded')
  }
  if ('expectedRevision' in req) {
    requireThat(req.expectedRevision === prior.revision, 'stale')
  }
  let draft: Proposal
  if (req.action === 'apply') {
    requireThat(
      pending &&
        pending.frame.baseRevision === prior.revision &&
        digest(pending.frame) === pending.digest,
      'stale'
    )
    receipt.proposalId = pending.id
    if (!auth.review) {
      return { ...receipt, status: 'approval_required' as const, cursor: version }
    }
    draft = pending
  } else if (req.action === 'undo') {
    const previous = state.previous(name, prior.revision)
    requireThat(previous, 'no_history')
    draft = preview(
      prior,
      {
        schema: 'portfolio.v1',
        kind: 'snapshot',
        book: name,
        stream: 'undo',
        seq: prior.revision,
        observedUs: previous.observedUs,
        complete: true,
        baseRevision: prior.revision,
        holdings: previous.positions
      },
      true
    )
  } else {
    const frame = portfolioFrame.parse(req.frame)
    requireThat(Buffer.byteLength(JSON.stringify(frame)) <= 1048576, 'frame_too_large')
    const exact = state.checkpoint(name, frame.stream, frame.seq)
    if (exact) {
      requireThat(exact.digest === digest(frame), 'sequence_conflict')
      return exact.receipt
    }
    const waiting = state.pending.find(
      (p) => p.frame.book === name && p.frame.stream === frame.stream && p.frame.seq === frame.seq
    )
    if (waiting) {
      requireThat(waiting.digest === digest(frame), 'sequence_conflict')
      return { ...receipt, cursor: version, proposalId: waiting.id }
    }
    requireThat(frame.baseRevision === prior.revision, 'stale')
    const last = state.latest(name, frame.stream)
    if (
      (last !== undefined && frame.seq <= last) ||
      (frame.kind === 'delta' && frame.observedUs < prior.observedUs) ||
      (frame.kind === 'delta' &&
        (prior.stale || prior.stream !== frame.stream || prior.seq + 1 !== frame.seq))
    ) {
      if (auth.feed && prior.revision) {
        state.stale(prior)
      }
      return save('resnapshot_required')
    }
    draft = preview(prior, frame)
  }
  receipt.proposalId = draft.id
  const { frame } = draft
  const automatic =
    action === 'stream' &&
    auth.feed?.book === name &&
    auth.feed.stream === frame.stream &&
    frame.kind === 'delta' &&
    !frame.removed.length &&
    !prior.stale
  if (action !== 'apply' && !automatic) {
    requireThat(state.pending.length < 32, 'too_many_pending')
    state.stage(draft)
    save('proposed')
    return { ...receipt, proposal: draft }
  }
  requireThat(
    draft.expires > Date.now() &&
      (!prior.stale || frame.kind === 'snapshot') &&
      digest(preview(prior, frame).after) === digest(draft.after),
    'stale'
  )
  if (!draft.undo) {
    portfolioFrame.parse(frame)
  }
  const book: Book = {
    committedUs: Date.now() * 1000,
    book: name,
    positions: draft.after,
    observedUs: frame.observedUs,
    revision: prior.revision + 1,
    seq: frame.seq,
    stream: frame.stream,
    stale: !!draft.undo
  }
  receipt.revision = book.revision
  state.commit(book, prior, draft, receipt)
  return save('committed')
}
