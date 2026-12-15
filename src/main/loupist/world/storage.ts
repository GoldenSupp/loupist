import { pinKnowledgeFile } from '../knowledge-files'
import { openProfileDatabase } from '../storage/profile-database'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { isMainThread } from 'node:worker_threads'
import Database from '../../sqlite/sync-database'
import { requireThat } from '../contract'

const appId = 0x574c4431
const schema =
  'CREATE TABLE journal(singleton INTEGER PRIMARY KEY CHECK(singleton=1), body BLOB NOT NULL) STRICT'
export const maxBytes = 512 * 1024

async function inspect(path: string, uid: number | undefined) {
  const file = await lstat(path).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined
    }
    throw error
  })
  if (file) {
    requireThat(
      file.isFile() &&
        file.nlink === 1 &&
        (process.platform === 'win32' || (file.uid === uid && (file.mode & 0o7777) === 0o600)) &&
        file.size <= 4 * maxBytes &&
        (await realpath(path)) === path,
      'denied'
    )
  }
  return file
}

async function preflight(path: string, uid: number | undefined) {
  const file = await inspect(path, uid)
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const side = await inspect(path + suffix, uid)
    requireThat(!side || (file && suffix === '-journal'), 'unsupported')
  }
  if (!file) {
    return false
  }
  const input = await open(
    path,
    process.platform === 'win32' ? 'r' : constants.O_RDONLY | constants.O_NOFOLLOW
  )
  try {
    const info = await input.stat()
    const header = Buffer.alloc(100)
    requireThat(
      info.dev === file.dev &&
        info.ino === file.ino &&
        (await input.read(header, 0, 100, 0)).bytesRead === 100 &&
        header.subarray(0, 16).equals(Buffer.from('SQLite format 3\0')) &&
        header[18] === 1 &&
        header[19] === 1 &&
        header.readUInt32BE(68) === appId &&
        header.readUInt32BE(60) === 1,
      'unsupported'
    )
  } finally {
    await input.close()
  }
  return true
}

function content(db: Database) {
  requireThat(
    db.pragma('application_id', { simple: true }) === appId &&
      db.pragma('user_version', { simple: true }) === 1 &&
      db.pragma('quick_check(1)', { simple: true }) === 'ok',
    'unsupported'
  )
  const tables = db.prepare('SELECT sql FROM sqlite_schema LIMIT 2').all()
  requireThat(tables.length === 1 && tables[0].sql === schema, 'unsupported')
  const row = db
    .prepare('SELECT body FROM journal WHERE singleton=1 AND length(body)<=?')
    .get(maxBytes)
  requireThat(row?.body instanceof Uint8Array, 'invalid')
  return Buffer.from(row.body)
}

async function legacy(
  directory: string,
  destination: string,
  consume?: (bytes: Buffer | undefined) => void,
  migrated = false
) {
  const uid = process.getuid?.()
  requireThat(
    !isMainThread &&
      (process.platform === 'win32' || uid !== undefined) &&
      /^[a-f0-9]{64}$/.test(destination),
    'denied'
  )
  const folder = join(directory, 'loupist')
  const info = await lstat(folder)
  requireThat(
    info.isDirectory() &&
      (process.platform === 'win32' || (info.uid === uid && (info.mode & 0o7777) === 0o700)) &&
      (await realpath(folder)) === folder,
    'denied'
  )
  const root = join(folder, `world-${destination}`)
  const path = join(root, 'changes.sqlite')
  async function exists() {
    const dir = await lstat(root).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return undefined
      }
      throw error
    })
    if (!dir) {
      return false
    }
    requireThat(
      dir.isDirectory() &&
        (process.platform === 'win32' || (dir.uid === uid && (dir.mode & 0o7777) === 0o700)) &&
        (await realpath(root)) === root,
      'unsupported'
    )
    return true
  }
  let before: Buffer | undefined
  if (await exists()) {
    const lease = pinKnowledgeFile(path, false, migrated)
    try {
      if (!(await preflight(path, uid))) {
        requireThat(migrated && lease.ino === undefined, 'unsupported')
        consume?.(undefined)
        return
      }
      lease.check()
      // SQLite may need to roll back an interrupted transaction after the header checks.
      const db = new Database(path, { fileMustExist: true })
      try {
        db.exec('PRAGMA trusted_schema=OFF; BEGIN')
        before = content(db)
        lease.check()
        consume?.(before)
      } finally {
        db.close()
      }
    } finally {
      lease.close()
    }
  }

  if (!before) {
    consume?.(undefined)
  }
  return before
}

// The receipts worker serializes turns for one profile and retires the handle after its last turn.
let profile: { directory: string; connection: ReturnType<typeof openProfileDatabase> } | undefined

function connection(directory: string) {
  if (!profile) {
    profile = {
      directory,
      connection: openProfileDatabase(directory, 'journal').catch((error) => {
        profile = undefined
        throw error
      })
    }
  }
  requireThat(profile.directory === directory, 'denied')
  return profile.connection
}

export async function closeJournalConnection() {
  const active = profile
  profile = undefined
  if (active) {
    const db = await active.connection
    db.close()
  }
}

export async function openJournal(directory: string, destination: string, lookups: string[] = []) {
  requireThat(!isMainThread && /^[a-f0-9]{64}$/.test(destination), 'denied')
  const row = { family: 'journal' as const, scope: destination, id: 0 }
  const archived = new Map<string, Buffer>()
  const db = await connection(directory)
  const prior = db.withJournalSnapshot(destination, (body, version) => {
    for (const scope of lookups) {
      const entry = db.run({ ...row, scope, op: 'read' }).row
      requireThat(entry, 'unavailable')
      if (entry.body) {
        archived.set(scope, Buffer.from(entry.body))
      }
    }
    return { body, version }
  })
  let version = prior.version
  const before = prior.body ?? (await legacy(directory, destination))
  async function commit(
    bytes: Buffer,
    authorize: () => void,
    live: () => void,
    archive?: ReadonlyMap<string, Buffer>
  ) {
    requireThat(bytes.length <= maxBytes, 'unsupported')
    authorize()
    if (!version && before) {
      const prior = await legacy(directory, destination)
      requireThat(prior && before.equals(prior), 'conflict')
      authorize()
      db.run({ ...row, op: 'write', body: before, expected: 0, legacy: true }, live)
      version++
    }
    db.run({ ...row, op: 'write', expected: version, body: bytes }, live, archive)
    version++
  }
  return { before, archived, commit }
}

export async function withLegacySnapshot(
  directory: string,
  destination: string,
  consume: (bytes: Buffer | undefined) => void,
  migrated: boolean
) {
  requireThat(!isMainThread && /^[a-f0-9]{64}$/.test(destination), 'denied')
  const db = await connection(directory)
  const found = db.withJournalSnapshot(destination, (bytes) => {
    if (bytes) {
      consume(bytes)
    }
    return !!bytes
  })
  if (!found) {
    await legacy(
      directory,
      destination,
      (fallback) => {
        db.withJournalSnapshot(destination, (bytes) => consume(bytes ?? fallback))
      },
      migrated
    )
  }
}
