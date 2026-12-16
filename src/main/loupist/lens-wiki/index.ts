import type { DatabaseSync } from 'node:sqlite'
import type { LensPage } from '../../../shared/loupist/lens-page'
import { digest } from './files'
import { omitUserSections } from './markdown'

const key = (text: string) => text.normalize('NFKC').trim().toLowerCase()

export function ensureIndex(db: DatabaseSync, pages: LensPage[]) {
  db.exec('CREATE TABLE IF NOT EXISTS wiki_index (id TEXT PRIMARY KEY, fingerprint TEXT)')
  const fingerprint = digest(JSON.stringify(pages))
  if (
    db.prepare("SELECT fingerprint FROM wiki_index WHERE id='v1'").get()?.fingerprint ===
    fingerprint
  ) {
    return
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS backlinks (source TEXT,target TEXT,private INTEGER, PRIMARY KEY(source,target,private));DELETE FROM backlinks'
  )
  const link = db.prepare('INSERT OR IGNORE INTO backlinks VALUES(?,?,?)')
  for (const local of [false, true]) {
    const table = local ? 'local_pages' : 'public_pages'
    db.exec(
      `CREATE VIRTUAL TABLE IF NOT EXISTS ${
        table
      } USING fts5(id UNINDEXED, title, content, tokenize='trigram');DELETE FROM ${table}`
    )
    const insert = db.prepare(`INSERT INTO ${table} VALUES(?,?,?)`)
    const titles = new Map<string, Set<string>>()
    const visible = pages.filter((page) => !page.archived && (local || !page.restricted))
    for (const page of visible) {
      for (const title of [page.id, page.title, ...page.aliases]) {
        const ids = titles.get(key(title)) ?? new Set()
        ids.add(page.id)
        titles.set(key(title), ids)
      }
    }
    for (const page of visible) {
      const body = local ? page.body : omitUserSections(page.body)
      const names = [...page.entities, ...page.peers].flatMap((ref) => [
        ref.name,
        ...(ref.aliases ?? [])
      ])
      insert.run(
        page.id,
        key(page.title),
        key([page.id, ...page.aliases, ...page.tags, ...names, body].join('\n'))
      )
      for (const match of body.matchAll(/\[\[([^\]#|\n]{1,512})(?:[#|][^\]\n]*)?\]\]/g)) {
        const targets = titles.get(key(match[1]))
        if (targets?.size === 1) {
          link.run(page.id, [...targets][0], Number(local))
        }
      }
    }
  }
  db.prepare("INSERT OR REPLACE INTO wiki_index VALUES ('v1',?)").run(fingerprint)
}

export function searchPages(db: DatabaseSync, query: string, includePrivate = false): string[] {
  const table = includePrivate ? 'local_pages' : 'public_pages'
  const term = key(query)
  if (!term) {
    return []
  }
  const rows =
    Array.from(term).length < 3
      ? db
          .prepare(`SELECT id FROM ${table} WHERE instr(title,?) OR instr(content,?) ORDER BY id`)
          .all(term, term)
      : db
          .prepare(`SELECT id FROM ${table} WHERE ${table} MATCH ? ORDER BY rank,id`)
          .all(`"${term.replaceAll('"', '""')}"`)
  return rows.map((row) => String(row.id))
}

export function backlinks(db: DatabaseSync, id: string, includePrivate = false): string[] {
  return db
    .prepare('SELECT source FROM backlinks WHERE target=? AND private=? ORDER BY source')
    .all(id, Number(includePrivate))
    .map((row) => String(row.source))
}
