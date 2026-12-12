import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, mkdir, rename, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { isMainThread } from 'node:worker_threads'
import Database from '../../sqlite/sync-database'
import { requireThat } from '../contract'

const appId = 0x574c4431
const schema =
  'CREATE TABLE journal(singleton INTEGER PRIMARY KEY CHECK(singleton=1), body BLOB NOT NULL) STRICT'
export const maxBytes = 512 * 1024

async function inspect(path: string, uid: number) {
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
        file.uid === uid &&
        (file.mode & 0o7777) === 0o600 &&
        file.size <= 4 * maxBytes &&
        (await realpath(path)) === path,
      'denied'
    )
  }
  return file
}

async function preflight(path: string, uid: number) {
  const file = await inspect(path, uid)
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const side = await inspect(path + suffix, uid)
    requireThat(!side || (file && suffix === '-journal'), 'unsupported')
  }
  if (!file) {
    return false
  }
  const input = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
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

async function syncDirectory(directory: string) {
  const handle = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY)
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

export async function openJournal(directory: string, destination: string) {
  const uid = process.getuid?.()
  requireThat(!isMainThread && uid !== undefined && /^[a-f0-9]{64}$/.test(destination), 'denied')
  const folder = join(directory, 'aie')
  const info = await lstat(folder)
  requireThat(
    info.uid === uid &&
      info.isDirectory() &&
      (info.mode & 0o7777) === 0o700 &&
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
        dir.uid === uid &&
        (dir.mode & 0o7777) === 0o700 &&
        (await realpath(root)) === root &&
        (await preflight(path, uid)),
      'unsupported'
    )
    return true
  }
  let before: Buffer | undefined
  if (await exists()) {
    // SQLite may need to roll back an interrupted transaction after the header checks.
    const db = new Database(path, { fileMustExist: true })
    try {
      db.exec('PRAGMA trusted_schema=OFF; BEGIN')
      before = content(db)
    } finally {
      db.close()
    }
  }

  async function commit(bytes: Buffer, authorize: () => void, live: () => void) {
    requireThat(bytes.length <= maxBytes && (await exists()) === !!before, 'conflict')
    const staging = before ? undefined : join(folder, `.world-${randomUUID()}`)
    const temp = staging && join(staging, 'changes.sqlite')
    let installed = false
    authorize()
    if (temp && staging) {
      await mkdir(staging, 0o700)
      const file = await open(temp, 'wx', 0o600)
      await file.close()
    }
    try {
      authorize()
      const db = new Database(temp ?? path, { fileMustExist: true })
      try {
        db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
        if (before) {
          requireThat(before.equals(content(db)), 'conflict')
          db.prepare('UPDATE journal SET body=? WHERE singleton=1').run(bytes)
        } else {
          db.exec(`PRAGMA application_id=${appId}; PRAGMA user_version=1; ${schema}`)
          db.prepare('INSERT INTO journal VALUES(1,?)').run(bytes)
        }
        // Never round-trip to the main permission callback while holding the SQLite write lock.
        live()
        db.exec('COMMIT')
      } finally {
        db.close()
      }
      if (staging) {
        await syncDirectory(staging)
        requireThat(!(await exists()), 'conflict')
        authorize()
        await rename(staging, root)
        installed = true
        await syncDirectory(folder)
      }
      before = bytes
    } finally {
      if (temp && staging && !installed) {
        await unlink(temp)
        await rmdir(staging)
      }
    }
  }
  return { before, commit }
}
