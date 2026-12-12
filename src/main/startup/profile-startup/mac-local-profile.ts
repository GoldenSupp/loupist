import { constants, type FileHandle, lstat, mkdir, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import {
  aieAppData,
  desktopProfileCandidate
} from '../../../shared/app-lifecycle/identity/aie-profile'
import { macLocalId } from '../mac-local-build'

export function requireLocal(condition: unknown): asserts condition {
  if (!condition) {
    throw new Error('Loupist refused an unverified local Mac launch')
  }
}

export function localPaths(nativeHome: string, background: boolean) {
  const parent = aieAppData('darwin', nativeHome)
  const home = join(parent, background ? 'loupist-aie-local-qa' : 'loupist-aie-local')
  const appData = aieAppData('darwin', home)
  return {
    home,
    appData,
    userData: desktopProfileCandidate(appData),
    temp: join(home, 'tmp'),
    logs: join(home, 'Library', 'Logs'),
    crashDumps: join(home, 'Library', 'CrashDumps'),
    cache: join(home, 'Library', 'Caches')
  }
}

async function checkDirectory(path: string, uid: number, privateOnly: boolean): Promise<void> {
  const stat = await lstat(path)
  requireLocal(
    stat.isDirectory() &&
      stat.uid === uid &&
      (privateOnly ? (stat.mode & 0o777) === 0o700 : !(stat.mode & 0o022)) &&
      (await realpath(path)) === path
  )
}

async function ensurePrivateDirectory(path: string, uid: number): Promise<boolean> {
  let created = false
  try {
    await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
    await mkdir(path, { mode: 0o700 })
    created = true
  }
  await checkDirectory(path, uid, true)
  return created
}

export class MacLocalMarkerError extends Error {
  constructor(home: string, cause?: unknown) {
    super(
      [
        'Loupist could not verify this profile. Quit all copies and wait for all profile activity to stop.',
        'In Finder, choose Go > Go to Folder and enter the path below.',
        home,
        'Keep the entire folder, including hidden files. Preserve the original and seek help with recovery. Do not delete or rename any files.'
      ].join('\n\n'),
      { cause }
    )
  }
}

async function verifyMarker(home: string, uid: number, background: boolean, create: boolean) {
  const marker = join(home, '.loupist-local')
  const identity = Buffer.from(JSON.stringify([macLocalId, uid, background]))
  const root = await lstat(home, { bigint: true })
  const checkRoot = async (): Promise<void> => {
    await checkDirectory(home, uid, true)
    const current = await lstat(home, { bigint: true })
    requireLocal(current.dev === root.dev && current.ino === root.ino)
  }
  const checkMarker = async (file: FileHandle) => {
    const owned = await file.stat({ bigint: true })
    requireLocal(
      owned.isFile() &&
        owned.uid === BigInt(uid) &&
        (owned.mode & 0o777n) === 0o600n &&
        owned.nlink === 1n &&
        owned.size <= BigInt(identity.length)
    )
    const bytes = Buffer.alloc(identity.length)
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
    await checkRoot()
    const current = await lstat(marker, { bigint: true })
    requireLocal(
      current.isFile() &&
        current.uid === BigInt(uid) &&
        (current.mode & 0o777n) === 0o600n &&
        current.dev === owned.dev &&
        current.ino === owned.ino &&
        current.nlink === 1n &&
        current.size === owned.size &&
        current.size === BigInt(bytesRead) &&
        bytes.subarray(0, bytesRead).equals(identity.subarray(0, bytesRead))
    )
    return { bytesRead, dev: owned.dev, ino: owned.ino }
  }

  // Only the exclusive creator may complete a prefix, on its original file. Never unlink by name.
  const createMarker = async () => {
    let file: FileHandle | undefined
    try {
      for (let attempt = 0; ; attempt++) {
        await checkRoot()
        try {
          const resume = file !== undefined
          file ??= await open(marker, 'ax+', 0o600)
          const { bytesRead, dev, ino } = await checkMarker(file)
          requireLocal(resume || bytesRead === 0)
          if (bytesRead < identity.length) {
            await file.writeFile(identity.subarray(bytesRead))
          }
          await file.sync()
          return { dev, ino }
        } catch (error) {
          if (attempt !== 0 || (error as NodeJS.ErrnoException).code !== 'ENOSPC') {
            throw error
          }
        }
      }
    } finally {
      await file?.close()
    }
  }

  const created = create ? await createMarker() : undefined
  await checkRoot()
  const file = await open(marker, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const { bytesRead, dev, ino } = await checkMarker(file)
    requireLocal(bytesRead === identity.length)
    requireLocal(!created || (dev === created.dev && ino === created.ino))
  } finally {
    await file.close()
  }
}

export async function prepareLocalProfile(nativeHome: string, uid: number, background: boolean) {
  requireLocal(uid > 0)
  for (const path of [nativeHome, join(nativeHome, 'Library'), aieAppData('darwin', nativeHome)]) {
    await checkDirectory(path, uid, false)
  }
  const paths = localPaths(nativeHome, background)
  const created = await ensurePrivateDirectory(paths.home, uid)
  try {
    await verifyMarker(paths.home, uid, background, created)
  } catch (error) {
    throw new MacLocalMarkerError(paths.home, error)
  }
  for (const path of [
    join(paths.home, 'Library'),
    paths.appData,
    paths.userData,
    paths.temp,
    paths.logs,
    paths.crashDumps,
    paths.cache
  ]) {
    await ensurePrivateDirectory(path, uid)
  }
  return paths
}
