import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
  type Stats
} from 'node:fs'
import { join } from 'node:path'
import Database from '../../../sqlite/sync-database'
import { isSqliteCorruption } from '../../../sqlite/sqlite-read-failure'
import { macLocalBuild } from '../../../startup/mac-local-build'
import { parseAutomationRunsMeta } from '../automation-runs/profile-state-automation-runs-validation'
import {
  AUTOMATION_RUNS_ARRAY,
  PROFILE_STATE_AUTOMATION_RUNS_META_TABLE,
  PROFILE_STATE_AUTOMATION_RUNS_TABLE
} from '../automation-runs/profile-state-automation-runs-model'
import { ProfileStateDatabaseOpenError } from '../database/profile-state-database-errors'
import {
  PROFILE_STATE_DATABASE_SCHEMA_VERSION,
  PROFILE_STATE_META_PROFILE_ID,
  PROFILE_STATE_META_REVISION,
  PROFILE_STATE_DOCUMENT_PARTS_META_TABLE,
  PROFILE_STATE_DOCUMENT_VERSION
} from '../database/profile-state-database-schema'

function verifyRestoreTarget(db: Database.Database, profileId: string): void {
  const identity = db
    .prepare('SELECT value FROM profile_state_meta WHERE key = ? LIMIT 2')
    .all(PROFILE_STATE_META_PROFILE_ID)
  if (identity.length !== 1 || typeof identity[0]?.value !== 'string') {
    unverifiedFormat()
  }
  if (identity[0].value !== profileId) {
    throw new ProfileStateDatabaseOpenError(
      'identity-mismatch',
      'Profile state database belongs to a different profile'
    )
  }
  const version = Number(db.pragma('user_version', { simple: true }))
  const revisionRow = db
    .prepare('SELECT value FROM profile_state_meta WHERE key = ?')
    .get(PROFILE_STATE_META_REVISION)
  const revision = revisionRow ? Number(revisionRow.value) : 0
  const hasDocuments = db.prepare('SELECT 1 FROM profile_state_documents LIMIT 1').get()
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    (revisionRow && revisionRow.value !== String(revision)) ||
    (revision === 0 && hasDocuments)
  ) {
    unverifiedFormat()
  }
  if (version < 2) {
    return
  }
  const markers = db
    .prepare(`SELECT domain, presence, domain_version, revision, updated_at, content_hash
    FROM ${PROFILE_STATE_AUTOMATION_RUNS_META_TABLE} LIMIT 2`)
    .all()
  const hasRuns = db.prepare(`SELECT 1 FROM ${PROFILE_STATE_AUTOMATION_RUNS_TABLE} LIMIT 1`).get()
  // Only an empty schema 2 store can legitimately lack a marker.
  if (version === 2 && !markers.length && !revision && !hasRuns && !hasDocuments) {
    return
  }
  const marker = parseAutomationRunsMeta(markers[0])
  if (
    markers.length !== 1 ||
    marker.revision > revision ||
    (hasRuns && marker.presence !== AUTOMATION_RUNS_ARRAY)
  ) {
    unverifiedFormat()
  }
}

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
  if (!macLocalBuild) {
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

function unverifiedFormat(cause?: unknown): never {
  throw new ProfileStateDatabaseOpenError(
    'unreadable',
    'Restore stopped because the profile format could not be verified. Keep the original profile and its sidecars together.',
    cause
  )
}

function occupiedProbe(cause?: unknown): never {
  throw new ProfileStateDatabaseOpenError(
    'unreadable',
    'Restore stopped. Preserve the profile and inspect the existing .verify-restore directory before retrying.',
    cause
  )
}

function ownedFile(stat: Stats): boolean {
  return stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid?.()
}

// Under exclusive maintenance only. Even a read-only open can create or change SQLite sidecars.
export function assertProfileRestoreSupported(path: string, profileId: string): void {
  if (!macLocalBuild) {
    return
  }
  const directory = `${path}.verify-restore`
  if (lstatSync(directory, { throwIfNoEntry: false })) {
    occupiedProbe()
  }
  const primary = lstatSync(path, { throwIfNoEntry: false })
  const wal = lstatSync(`${path}-wal`, { throwIfNoEntry: false })
  const journal = lstatSync(`${path}-journal`, { throwIfNoEntry: false })
  const shm = lstatSync(`${path}-shm`, { throwIfNoEntry: false })
  if (!primary && !wal && !journal && !shm) {
    return
  }
  if (
    !primary ||
    !ownedFile(primary) ||
    (wal && !ownedFile(wal)) ||
    (shm && !ownedFile(shm)) ||
    journal
  ) {
    unverifiedFormat()
  }
  // Never reuse or collect a previous attempt. A crash leaves at most one occupied slot.
  mkdirSync(directory, { mode: 0o700 })
  const slot = lstatSync(directory)
  const files = new Map<string, Stats>()
  const checkSlot = () => {
    const now = lstatSync(directory)
    if (
      !now.isDirectory() ||
      now.uid !== process.getuid?.() ||
      (now.mode & 0o777) !== 0o700 ||
      now.dev !== slot.dev ||
      now.ino !== slot.ino ||
      readdirSync(directory).length !== files.size
    ) {
      occupiedProbe()
    }
    for (const [file, original] of files) {
      const current = lstatSync(file)
      if (!ownedFile(current) || current.dev !== original.dev || current.ino !== original.ino) {
        occupiedProbe()
      }
    }
  }

  try {
    const probe = join(directory, 'profile-state.db')
    for (const suffix of ['', '-wal', '-shm']) {
      checkSlot()
      const file = probe + suffix
      if (suffix === '' || (suffix === '-wal' && wal)) {
        copyFileSync(path + suffix, file, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL)
      } else {
        writeFileSync(file, '', { flag: 'wx', mode: 0o600 })
      }
      files.set(file, lstatSync(file))
    }
    checkSlot()
    const db = new Database(probe, { readonly: true, fileMustExist: true })
    try {
      assertSupportedProfileFormat(db, true)
      verifyRestoreTarget(db, profileId)
    } finally {
      db.close()
    }
  } catch (error) {
    if (
      error instanceof ProfileStateDatabaseOpenError &&
      (error.code === 'newer-schema' || error.code === 'identity-mismatch')
    ) {
      throw error
    }
    unverifiedFormat(error)
  } finally {
    checkSlot()
    for (const file of files.keys()) {
      unlinkSync(file)
    }
    rmdirSync(directory)
  }
}
