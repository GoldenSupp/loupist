import { pinKnowledgeFile } from '../knowledge-files'
import { connect } from '../../loupist/storage/database'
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
  consume?: (bytes: Buffer | undefined) => void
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
    const lease = pinKnowledgeFile(path)
    try {
      requireThat(await preflight(path, uid), 'unsupported')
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

export async function openJournal(directory: string, destination: string) {
  requireThat(!isMainThread && /^[a-f0-9]{64}$/.test(destination), 'denied')
  const row = { family: 'journal' as const, scope: destination, id: 0 }
  const db = await connect(directory, 'journal')
  let version = 0
  let before: Buffer | undefined
  try {
    const prior = db.run({ ...row, op: 'read' }).row
    requireThat(prior, 'unavailable')
    version = prior.version
    before = prior.body ? Buffer.from(prior.body) : await legacy(directory, destination)
  } finally {
    db.close()
  }
  async function commit(bytes: Buffer, authorize: () => void, live: () => void) {
    requireThat(bytes.length <= maxBytes, 'unsupported')
    authorize()
    const writer = await connect(directory, 'journal')
    try {
      authorize()
      if (!version && before) {
        const prior = await legacy(directory, destination)
        requireThat(prior && before.equals(prior), 'conflict')
        authorize()
        writer.run({ ...row, op: 'write', body: before, expected: 0, legacy: true }, live)
        version++
      }
      writer.run({ ...row, op: 'write', expected: version, body: bytes }, live)
      version++
    } finally {
      writer.close()
    }
  }
  return { before, commit }
}

export async function withLegacySnapshot(
  directory: string,
  destination: string,
  consume: (bytes: Buffer | undefined) => void
) {
  requireThat(!isMainThread && /^[a-f0-9]{64}$/.test(destination), 'denied')
  const db = await connect(directory, 'journal')
  try {
    const found = db.withJournalSnapshot(destination, (bytes) => {
      if (bytes) {
        consume(bytes)
      }
      return !!bytes
    })
    if (!found) {
      await legacy(directory, destination, (fallback) => {
        db.withJournalSnapshot(destination, (bytes) => consume(bytes ?? fallback))
      })
    }
  } finally {
    db.close()
  }
}
