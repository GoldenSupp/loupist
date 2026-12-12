import { createHash } from 'node:crypto'
import type { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'

const schema = `CREATE TABLE aie_local_project_roots (
  root TEXT PRIMARY KEY NOT NULL,
  format_version INTEGER NOT NULL,
  binding TEXT NOT NULL
) WITHOUT ROWID`

function layout({ db }: OrchestrationDb) {
  return db.prepare("SELECT sql FROM sqlite_master WHERE name = 'aie_local_project_roots'").get()
}

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

// Only the successful creation path can initialize the table or insert a root.
export function recordProjectRoot(database: OrchestrationDb, root: string, binding: string) {
  const existing = layout(database)
  if (!existing) {
    database.db.exec(schema)
  } else if (existing.sql !== schema) {
    return
  }
  database.db
    .prepare(
      'INSERT INTO aie_local_project_roots (root, format_version, binding) VALUES (?, 1, ?) ON CONFLICT(root) DO NOTHING'
    )
    .run(digest(root), binding)
}

export function matchesProjectRoot(database: OrchestrationDb, root: string, binding: string) {
  if (layout(database)?.sql !== schema) {
    return false
  }
  const row = database.db
    .prepare('SELECT format_version, binding FROM aie_local_project_roots WHERE root = ?')
    .get(digest(root))
  return row?.format_version === 1 && row.binding === binding
}
