import { createHash, randomUUID } from 'node:crypto'
import { constants, lstatSync } from 'node:fs'
import { link, lstat, open, realpath, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { isMainThread } from 'node:worker_threads'
import { KnowledgeFailure, type Identity } from './knowledge-boundary'
import type { Provision } from './knowledge-operations'
import { id } from '../../shared/rpc-contract/aie-execution-params'
import Database from '../sqlite/sync-database'
import { requireThat } from './contract'
import { openKnowledgeNative } from './knowledge-native'

// Match the native schema fingerprints, including v4's sole addition, config.annotation TEXT.
const layouts = new Map([
  [1, '2846bc12a96411bdd1512283a08bd576906c246a80d931c24474f83677f0348a'],
  [2, 'b9f7dc21d515d8c1810ee294aaeebae33c411b8c1c65fac22217b944289caec0'],
  [3, '5f4cf744c50c7cd179193bc05acd0241be6da4e93acd6381060613de5f68ea6d'],
  [4, '8fe3e49e2f640d0b90d39f415a2b8da9f5895550696f4d6ff8b955f615a5ec74']
])

function requireLayout(db: Database) {
  const version = db.pragma('main.user_version', { simple: true })
  if (
    !db.isTransaction ||
    db.pragma('main.application_id', { simple: true }) !== 0x41494531 ||
    typeof version !== 'number' ||
    !layouts.has(version)
  ) {
    throw new KnowledgeFailure('unsupported')
  }
  const rows = db
    .prepare(`SELECT type,name,tbl_name,sql FROM main.sqlite_schema
      WHERE NOT (type='table' AND name=tbl_name AND (
        (name='sqlite_stat1' AND sql IS 'CREATE TABLE sqlite_stat1(tbl,idx,stat)') OR
        (name='sqlite_stat4' AND sql IS 'CREATE TABLE sqlite_stat4(tbl,idx,neq,nlt,ndlt,sample)')
      )) ORDER BY type,name LIMIT 37`)
    .all()
    .map(({ type, name, tbl_name, sql }) => [type, name, tbl_name, sql])
  const digest = createHash('sha256')
    .update(JSON.stringify(['aie.knowledge.v1', 'schema', rows]))
    .digest('hex')
  if (digest !== layouts.get(version)) {
    throw new KnowledgeFailure('unsupported')
  }
  return version
}

function readLayout(path: string) {
  const db = new Database(path, { fileMustExist: true, readonly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF; BEGIN')
    return requireLayout(db)
  } finally {
    db.close()
  }
}

async function existing(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error
    }
    return undefined
  }
}

export async function inspectKnowledgeFiles(path: string, uid: number) {
  const primary = await existing(path)
  if (primary) {
    requireThat(
      primary.uid === uid &&
        primary.isFile() &&
        primary.nlink === 1 &&
        (primary.mode & 0o7777) === 0o600 &&
        (await realpath(path)) === path,
      'unavailable'
    )
    // Validate the files before SQLite opens them. The live header may be in the WAL.
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await file.stat()
      const header = Buffer.alloc(100)
      requireThat(info.ino === primary.ino && info.dev === primary.dev, 'unavailable')
      if (
        (await file.read(header, 0, header.length, 0)).bytesRead !== header.length ||
        !header.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'))
      ) {
        throw new KnowledgeFailure('unsupported')
      }
    } finally {
      await file.close()
    }
  }
  for (const suffix of ['-journal', '-wal', '-shm']) {
    const sidecar = await existing(path + suffix)
    requireThat(
      !sidecar ||
        (primary &&
          sidecar.isFile() &&
          sidecar.nlink === 1 &&
          sidecar.uid === uid &&
          (sidecar.mode & 0o7777) === 0o600),
      'unavailable'
    )
  }
  return primary && { dev: primary.dev, ino: primary.ino, version: readLayout(path) }
}

async function openAndClose(storePath: string, provision: Provision) {
  const owner = await openKnowledgeNative({
    addonPath: provision.addonPath,
    addonSha256: provision.addonSha256,
    storePath,
    current: () => undefined,
    canUse: () => false,
    canWrite: () => false
  })
  owner.close()
}

// Earlier protocol-1 addons can open v3 files but create only v2. Verify the pinned worker once.
let checkedAddon: string | undefined

async function prepareStore(
  path: string,
  uid: number,
  current: () => boolean,
  provision: Provision
) {
  const original = await inspectKnowledgeFiles(path, uid)
  requireThat(current(), 'denied')
  if (!original || checkedAddon !== provision.addonSha256) {
    const storePath = `${path}.${randomUUID()}`
    const file = await open(storePath, 'wx', 0o600)
    try {
      await file.close()
      requireThat(current(), 'denied')
      await openAndClose(storePath, provision)
      const created = await inspectKnowledgeFiles(storePath, uid)
      requireThat(created?.version === 3, 'unavailable')
      checkedAddon = provision.addonSha256
      if (!original) {
        requireThat(!(await inspectKnowledgeFiles(path, uid)) && current(), 'unavailable')
        await link(storePath, path)
      }
    } finally {
      await unlink(storePath)
    }
  }
  const before = await inspectKnowledgeFiles(path, uid)
  requireThat(
    before && (!original || (before.dev === original.dev && before.ino === original.ino)),
    'unavailable'
  )
  const addon = await lstat(provision.addonPath, { bigint: true })
  requireThat(current(), 'denied')
  await openAndClose(path, provision)
  const file = await inspectKnowledgeFiles(path, uid)
  requireThat(file && file.dev === before.dev && file.ino === before.ino, 'unavailable')
  return { addon, file, version: before.version === 4 ? 4 : 3 }
}

// Private worker hook for an expressly authorized first setup. The native handle must be closed.
export async function provisionKnowledgeScope(
  directory: string,
  actor: Identity,
  current: () => boolean,
  provision: Provision,
  live: () => boolean
): Promise<void> {
  requireThat(
    !isMainThread &&
      process.platform === 'darwin' &&
      provision.desktopSetup === true &&
      actor.actor === 'agent' &&
      current(),
    'denied'
  )
  const { hostId, projectId, viewerId } = actor.principal
  const scope = JSON.stringify({
    hostId: id.parse(hostId),
    owner: { [actor.ownerKind]: id.parse(projectId) }
  })
  id.parse(viewerId)
  id.parse(actor.principal.callerKey)
  id.parse(actor.sessionId)
  id.parse(actor.storeWorkspaceId)
  const folder = join(directory, 'aie')
  const base = await lstat(folder)
  const uid = process.getuid?.()
  requireThat(
    uid !== undefined &&
      base.uid === uid &&
      base.isDirectory() &&
      (base.mode & 0o7777) === 0o700 &&
      (await realpath(folder)) === folder,
    'unavailable'
  )
  const path = join(folder, 'knowledge-v1.sqlite')
  const prepared = await prepareStore(path, uid, current, provision)
  requireThat(current(), 'denied')
  // The final policy round trip may outlive the verified addon or the profile file.
  const addon = lstatSync(provision.addonPath, { bigint: true })
  const file = lstatSync(path)
  requireThat(
    addon.isFile() &&
      addon.nlink === 1n &&
      addon.dev === prepared.addon.dev &&
      addon.ino === prepared.addon.ino &&
      addon.ctimeNs === prepared.addon.ctimeNs &&
      file.isFile() &&
      file.nlink === 1 &&
      file.dev === prepared.file.dev &&
      file.ino === prepared.file.ino &&
      file.uid === uid &&
      (file.mode & 0o7777) === 0o600,
    'unavailable'
  )
  const db = new Database(path, { fileMustExist: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
    if (requireLayout(db) !== prepared.version) {
      throw new KnowledgeFailure('unsupported')
    }
    requireThat(!db.prepare('SELECT 1 FROM config WHERE scope=? LIMIT 1').get(scope), 'conflict')
    // Only create the initial viewer. Never re-enable a revoked row or add a viewer to another scope.
    db.prepare(`INSERT INTO scope_access(scope,viewer,epoch,enabled)
      SELECT ?,?,1,1 WHERE NOT EXISTS(SELECT 1 FROM scope_access WHERE scope=?)`).run(
      scope,
      viewerId,
      scope
    )
    requireThat(
      db
        .prepare('SELECT 1 FROM scope_access WHERE scope=? AND viewer=? AND enabled=1 AND epoch>0')
        .get(scope, viewerId) && live(),
      'denied'
    )
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}
