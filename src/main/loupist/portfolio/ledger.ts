import type Database from '../../sqlite/sync-database'
import type { Book, Proposal, PortfolioReceipt } from '../../../shared/loupist/portfolio'
import { requireThat } from '../../aie/contract'
import type { BooksOperation, BooksResult } from '../storage/protocol'
import { transact } from './transaction'

export const ledgerSchema = {
  books:
    'CREATE TABLE books(scope TEXT, book TEXT, head TEXT NOT NULL, PRIMARY KEY(scope,book)) STRICT',
  positions:
    'CREATE TABLE positions(scope TEXT, book TEXT, position TEXT, ordinal INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(scope,book,position)) STRICT',
  proposals:
    'CREATE TABLE proposals(scope TEXT, workspace TEXT, id TEXT, book TEXT NOT NULL, expires INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(scope,workspace,id)) STRICT',
  commits:
    'CREATE TABLE commits(scope TEXT, book TEXT, revision INTEGER, before TEXT NOT NULL, request TEXT NOT NULL, PRIMARY KEY(scope,book,revision)) STRICT',
  receipts:
    'CREATE TABLE receipts(scope TEXT, workspace TEXT, request TEXT, digest TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(scope,workspace,request)) STRICT',
  streams:
    'CREATE TABLE streams(scope TEXT, book TEXT, stream TEXT, seq INTEGER, digest TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(scope,book,stream,seq)) STRICT',
  portfolio_changes: 'CREATE INDEX portfolio_changes ON changes(family,scope,version)'
}
function parse<T>(value: unknown): T {
  requireThat(typeof value === 'string', 'corrupt')
  return JSON.parse(value)
}
function record(row: Record<string, unknown> | undefined) {
  if (!row) {
    return
  }
  return { digest: row.digest, receipt: parse<PortfolioReceipt>(row.body) }
}
function ledger(
  db: Database,
  scope: string,
  workspace: string,
  changed: (receipt: PortfolioReceipt) => void
) {
  const latest = db
    .prepare("SELECT max(version) AS n FROM changes WHERE family='portfolio' AND scope=?")
    .get(scope)
  const cursor = Number(latest?.n ?? 0)
  const proposals = db
    .prepare(
      'SELECT body FROM proposals WHERE scope=? AND workspace=? AND expires>? ORDER BY rowid'
    )
    .all(scope, workspace, Date.now())
    .map((row) => parse<Proposal>(row.body))
  const update = db.prepare('INSERT OR REPLACE INTO books VALUES (?,?,?)')
  function saveHead(book: Book) {
    const { positions, ...head } = book
    update.run(scope, book.book, JSON.stringify(head))
    return positions
  }
  return {
    cursor,
    pending: proposals.filter((p) => !p.supersededBy),
    superseded: proposals.filter((p) => p.supersededBy),
    books(name?: string) {
      const heads = name
        ? db.prepare('SELECT head FROM books WHERE scope=? AND book=?').all(scope, name)
        : db.prepare('SELECT head FROM books WHERE scope=? ORDER BY book').all(scope)
      const rows = db.prepare(
        'SELECT body FROM positions WHERE scope=? AND book=? ORDER BY ordinal'
      )
      return heads.map(({ head }) => {
        const book = parse<Book>(head)
        book.positions = rows
          .all(scope, book.book)
          .map((row) => parse<Book['positions'][number]>(row.body))
        return book
      })
    },
    receipt(id: string) {
      const saved = record(
        db
          .prepare('SELECT digest,body FROM receipts WHERE scope=? AND workspace=? AND request=?')
          .get(scope, workspace, id)
      )
      if (saved?.receipt.status === 'proposed') {
        const proposal = proposals.find((p) => p.id === saved.receipt.proposalId)
        saved.receipt.proposalStatus = proposal?.supersededBy
          ? 'superseded'
          : proposal
            ? 'pending'
            : 'closed'
      }
      return saved && { hash: saved.digest, receipt: saved.receipt }
    },
    save(hash: string, receipt: PortfolioReceipt) {
      db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(
        scope,
        workspace,
        receipt.requestId,
        hash,
        JSON.stringify(receipt)
      )
      db.prepare("INSERT INTO changes(family,scope,version) VALUES ('portfolio',?,?)").run(
        scope,
        receipt.cursor
      )
      db.prepare('DELETE FROM proposals WHERE scope=? AND expires<=?').run(scope, Date.now())
      changed(receipt)
    },
    previous(name: string, revision: number) {
      const row = db
        .prepare('SELECT before FROM commits WHERE scope=? AND book=? AND revision=?')
        .get(scope, name, revision)
      return row && parse<Book>(row.before)
    },
    checkpoint(name: string, stream: string, seq: number) {
      return record(
        db
          .prepare(
            'SELECT digest,body FROM streams WHERE scope=? AND book=? AND stream=? AND seq=?'
          )
          .get(scope, name, stream, seq)
      )
    },
    latest(name: string, stream: string) {
      const row = db
        .prepare(
          'SELECT seq FROM streams WHERE scope=? AND book=? AND stream=? ORDER BY seq DESC LIMIT 1'
        )
        .get(scope, name, stream)
      return row && Number(row.seq)
    },
    stale(prior: Book) {
      saveHead({ ...prior, stale: true })
    },
    stage(draft: Proposal) {
      db.prepare('INSERT INTO proposals VALUES(?,?,?,?,?,?)').run(
        scope,
        workspace,
        draft.id,
        draft.frame.book,
        draft.expires,
        JSON.stringify(draft)
      )
    },
    discard(id: string) {
      db.prepare('DELETE FROM proposals WHERE scope=? AND workspace=? AND id=?').run(
        scope,
        workspace,
        id
      )
    },
    commit(book: Book, prior: Book, draft: Proposal, receipt: PortfolioReceipt) {
      const name = book.book
      if (!prior.revision) {
        requireThat(
          Number(db.prepare('SELECT count(*) AS n FROM books WHERE scope=?').get(scope)?.n) < 32,
          'book_limit'
        )
      }
      const positions = saveHead(book)
      db.prepare('DELETE FROM positions WHERE scope=? AND book=?').run(scope, name)
      const insert = db.prepare('INSERT INTO positions VALUES(?,?,?,?,?)')
      positions.forEach((row, i) => insert.run(scope, name, row.positionId, i, JSON.stringify(row)))
      db.prepare('INSERT INTO commits VALUES(?,?,?,?,?)').run(
        scope,
        name,
        book.revision,
        JSON.stringify(prior),
        receipt.requestId
      )
      db.prepare('DELETE FROM proposals WHERE scope=? AND workspace=? AND id=?').run(
        scope,
        workspace,
        draft.id
      )
      db.prepare(`UPDATE proposals SET body=json_set(body,'$.supersededBy',?,'$.reason','book_advanced')
         WHERE scope=? AND book=? AND json_extract(body,'$.supersededBy') IS NULL`).run(
        book.revision,
        scope,
        name
      )
      if (!draft.undo) {
        db.prepare('INSERT INTO streams VALUES(?,?,?,?,?,?)').run(
          scope,
          name,
          book.stream,
          book.seq,
          draft.digest,
          JSON.stringify(receipt)
        )
      }
    }
  }
}
export type Ledger = ReturnType<typeof ledger>
export function runBooks(
  db: Database,
  { scope, policy, request }: BooksOperation,
  check: () => void
): BooksResult {
  db.exec(request.action === 'list' ? 'BEGIN' : 'BEGIN IMMEDIATE')
  try {
    let change: PortfolioReceipt | undefined
    const state = ledger(db, scope, policy.workspace ?? scope, (receipt) => {
      change = receipt
    })
    const result = transact(state, request, policy)
    check()
    db.exec('COMMIT')
    return { result, change }
  } finally {
    if (db.isTransaction) {
      db.exec('ROLLBACK')
    }
  }
}
