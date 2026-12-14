import type Database from '../../../sqlite/sync-database'
import { isSqliteCorruption } from '../../../sqlite/sqlite-read-failure'
import { strictLocalProfile } from '../../../startup/desktop-runtime-policy'
import { PROFILE_STATE_AUTOMATION_RUNS_META_TABLE } from '../automation-runs/profile-state-automation-runs-model'
import { ProfileStateDatabaseOpenError } from './profile-state-database-errors'
import {
  PROFILE_STATE_DATABASE_SCHEMA_VERSION,
  PROFILE_STATE_DOCUMENT_PARTS_META_TABLE,
  PROFILE_STATE_DOCUMENT_VERSION
} from './profile-state-database-schema'

function newerFormat(): never {
  throw new ProfileStateDatabaseOpenError(
    'newer-schema',
    'This profile needs a newer version of Loupist. Reopen it with the version that saved it or later.'
  )
}

const domainTables = [
  'profile_state_documents',
  PROFILE_STATE_AUTOMATION_RUNS_META_TABLE,
  PROFILE_STATE_DOCUMENT_PARTS_META_TABLE
]

// A later writer can change a format without advancing the profile revision.
export function assertSupportedProfileFormat(db: Database.Database, restoring = false): void {
  if (!strictLocalProfile()) {
    return
  }
  const version = Number(db.pragma('user_version', { simple: true }))
  if (version > PROFILE_STATE_DATABASE_SCHEMA_VERSION) {
    newerFormat()
  }
  const exists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? COLLATE NOCASE"
  )
  const tables = domainTables.filter((table) => exists.get(table))
  let corruption
  for (const table of tables) {
    // A damaged leaf can hide a future tag on either side. Never accept an incomplete scan.
    for (const direction of ['ASC', 'DESC']) {
      try {
        const future = db
          .prepare(
            `SELECT 1 FROM ${table} WHERE typeof(domain_version) = 'integer'
           AND domain_version > ? ORDER BY rowid ${direction} LIMIT 1`
          )
          .get(PROFILE_STATE_DOCUMENT_VERSION)
        if (future) {
          newerFormat()
        }
        break
      } catch (error) {
        if (!isSqliteCorruption(error)) {
          throw error
        }
        corruption ??= error
      }
    }
  }
  if (corruption) {
    throw corruption
  }
  if (
    restoring &&
    (version < 1 ||
      !tables.includes('profile_state_documents') ||
      (version >= 2 && !tables.includes(PROFILE_STATE_AUTOMATION_RUNS_META_TABLE)))
  ) {
    throw new ProfileStateDatabaseOpenError('unreadable', 'Missing profile domain metadata')
  }
  for (const table of tables) {
    if (
      db
        .prepare(`SELECT 1 FROM ${table} WHERE domain_version IS NOT ? LIMIT 1`)
        .get(PROFILE_STATE_DOCUMENT_VERSION)
    ) {
      throw new ProfileStateDatabaseOpenError('unreadable', 'Invalid profile domain version')
    }
  }
}
