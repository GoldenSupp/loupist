import type Database from '../../sqlite/sync-database'
import type { Proposal } from '../../../shared/loupist/portfolio'
import { requireThat } from '../contract'
import { digest } from './transaction'

// Each profile owns a separate loupist.sqlite. Drafts and request IDs stay private to their workspace.
export const portfolioScope = 'profile'

export function migrateBooks(db: Database) {
  const done = db.prepare("SELECT 1 FROM imports WHERE family='portfolio' AND scope=?")
  if (done.get(portfolioScope)) {
    return
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    if (!done.get(portfolioScope)) {
      const rows = db
        .prepare(`SELECT scope,book FROM books UNION SELECT scope,book FROM proposals
        ORDER BY book,scope`)
        .all()
      const reserved = new Set(rows.map((row) => String(row.book)))
      const used = new Set<string>()
      for (const { scope, book } of rows) {
        requireThat(typeof scope === 'string' && typeof book === 'string', 'corrupt')
        let id = book
        if (used.has(id)) {
          let n = 2
          do {
            const suffix = `-${n++}`
            id = book.slice(0, 128 - suffix.length) + suffix
          } while (reserved.has(id))
          reserved.add(id)
          renameReferences(db, scope, book, id)
        }
        used.add(id)
        db.prepare(`UPDATE books SET scope=?, book=?, head=json_set(head,'$.book',?,'$.name',?,'$.mode','live')
          WHERE scope=? AND book=?`).run(portfolioScope, id, id, book, scope, book)
        for (const table of ['positions', 'commits', 'streams']) {
          db.prepare(`UPDATE ${table} SET scope=?,book=? WHERE scope=? AND book=?`).run(
            portfolioScope,
            id,
            scope,
            book
          )
        }
      }
      db.prepare("UPDATE changes SET scope=?, version=cursor WHERE family='portfolio'").run(
        portfolioScope
      )
      db.prepare("INSERT INTO imports VALUES ('portfolio',?,'profile-v1')").run(portfolioScope)
    }
    db.exec('COMMIT')
  } finally {
    if (db.isTransaction) {
      db.exec('ROLLBACK')
    }
  }
}

function renameReferences(db: Database, scope: string, book: string, id: string) {
  db.prepare(
    `UPDATE receipts SET body=json_set(body,'$.objectRef',?) WHERE scope=? AND json_extract(body,'$.objectRef')=?`
  ).run(id, scope, book)
  db.prepare(`UPDATE streams SET body=json_set(body,'$.objectRef',?,'$.originalBook',?)
    WHERE scope=? AND book=?`).run(id, book, scope, book)
  for (const row of db
    .prepare('SELECT rowid,body FROM proposals WHERE scope=? AND book=?')
    .all(scope, book)) {
    const proposal: Proposal = JSON.parse(String(row.body))
    requireThat(
      proposal.digest === digest(proposal.frame) && proposal.frame.book === book,
      'corrupt'
    )
    proposal.frame.book = id
    proposal.digest = digest(proposal.frame)
    db.prepare('UPDATE proposals SET book=?,body=? WHERE rowid=?').run(
      id,
      JSON.stringify(proposal),
      Number(row.rowid)
    )
  }
}
