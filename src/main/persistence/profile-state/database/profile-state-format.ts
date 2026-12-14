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

export function assertSupportedDomainVersion(version: number): void {
  if (strictLocalProfile() && version > PROFILE_STATE_DOCUMENT_VERSION) {
    newerFormat()
  }
}

// Return the format verdict in the same snapshot as the identity or revision, even without a meta row.
export function profileStateMetaSql(tables?: ReadonlySet<string>): string {
  const metadata = 'SELECT value FROM profile_state_meta WHERE key = ?'
  if (!strictLocalProfile() || !tables) {
    return metadata
  }
  const domains = [
    'profile_state_documents',
    PROFILE_STATE_AUTOMATION_RUNS_META_TABLE,
    PROFILE_STATE_DOCUMENT_PARTS_META_TABLE
  ].filter((table) => tables.has(table))
  const future = domains.map(
    (table) =>
      `WHEN EXISTS(SELECT 1 FROM ${table} WHERE typeof(domain_version) = 'integer'
      AND domain_version > ${PROFILE_STATE_DOCUMENT_VERSION}) THEN 'future'`
  )
  const invalid = domains.map(
    (table) =>
      `WHEN EXISTS(SELECT 1 FROM ${table} WHERE domain_version IS NOT ${PROFILE_STATE_DOCUMENT_VERSION}) THEN 'invalid'`
  )
  return `SELECT (${metadata}) AS value, CASE
    WHEN (SELECT user_version FROM pragma_user_version()) > ${PROFILE_STATE_DATABASE_SCHEMA_VERSION} THEN 'future'
    ${future.join('\n')}
    ${invalid.join('\n')}
    ELSE 'supported' END AS format`
}

export function assertProfileStateMetaFormat(row: unknown): void {
  if (!strictLocalProfile()) {
    return
  }
  const format = row && typeof row === 'object' && 'format' in row ? row.format : undefined
  if (format === 'future') {
    newerFormat()
  }
  if (format !== 'supported') {
    throw new ProfileStateDatabaseOpenError('unreadable', 'Invalid profile domain version')
  }
}
