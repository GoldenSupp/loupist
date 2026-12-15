import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'

type FileStats = Awaited<ReturnType<typeof lstat>>

export type AnchoredDir = {
  readonly rootReal: string
  readonly segments: readonly string[]
  readonly path: string
}

function errnoCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : undefined
}

function sameIdentity(a: FileStats, b: FileStats): boolean {
  return a.dev === b.dev && a.ino === b.ino
}

function assertSafeName(name: string): void {
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name)) {
    throw new Error(`unsafe_bundle_name:${name}`)
  }
}

async function verifyCanonicalDir(dirPath: string): Promise<FileStats> {
  const stat = await lstat(dirPath)
  if (stat.isSymbolicLink() || !stat.isDirectory() || (await realpath(dirPath)) !== dirPath) {
    throw new Error(`linked_bundle_dir:${dirPath}`)
  }
  return stat
}

export async function ensureVerifiedRoot(stateDir: string): Promise<string> {
  let info = await lstat(stateDir).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (!info) {
    await mkdir(stateDir, { recursive: true })
    info = await lstat(stateDir)
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`unsafe_bundle_root:${stateDir}`)
  }
  return realpath(stateDir)
}

export async function verifyAnchoredDir(anchor: AnchoredDir): Promise<FileStats> {
  const rootStat = await verifyCanonicalDir(anchor.rootReal)
  let current = anchor.rootReal
  let lastStat = rootStat
  for (const segment of anchor.segments) {
    assertSafeName(segment)
    current = join(current, segment)
    lastStat = await verifyCanonicalDir(current)
  }
  if (current !== anchor.path) {
    throw new Error(`anchored_path_mismatch:${anchor.path}`)
  }
  return lastStat
}

export async function ensureAnchoredDir(
  rootReal: string,
  segments: readonly string[]
): Promise<AnchoredDir> {
  await verifyCanonicalDir(rootReal)
  let current = rootReal
  for (const segment of segments) {
    assertSafeName(segment)
    const next = join(current, segment)
    const existing = await lstat(next).catch((err: unknown) =>
      errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
    )
    if (!existing) {
      await mkdir(next, { mode: 0o700 }).catch((err: unknown) => {
        if (errnoCode(err) !== 'EEXIST') {
          throw err
        }
      })
    }
    await verifyCanonicalDir(next)
    current = next
  }
  return { rootReal, segments: [...segments], path: current }
}

async function assertTreeUnlinked(dirReal: string, depth: number): Promise<void> {
  if (depth > 4) {
    throw new Error(`bundle_depth_exceeded:${dirReal}`)
  }
  await verifyCanonicalDir(dirReal)
  const entries = await readdir(dirReal, { withFileTypes: true })
  for (const entry of entries) {
    assertSafeName(entry.name)
    const child = join(dirReal, entry.name)
    const stat = await lstat(child)
    if (stat.isSymbolicLink() || (await realpath(child)) !== child) {
      throw new Error(`linked_bundle_entry:${child}`)
    }
    if (stat.isDirectory()) {
      await assertTreeUnlinked(child, depth + 1)
    } else if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error(`unsafe_bundle_entry:${child}`)
    }
  }
}

export async function assertNoLinkedEntriesAnchored(anchor: AnchoredDir): Promise<void> {
  await verifyAnchoredDir(anchor)
  await assertTreeUnlinked(anchor.path, 0)
  await verifyAnchoredDir(anchor)
}

export async function readAnchoredFile(anchor: AnchoredDir, name: string): Promise<string | null> {
  assertSafeName(name)
  const dirStat = await verifyAnchoredDir(anchor)
  const target = join(anchor.path, name)
  const stat = await lstat(target).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (!stat) {
    return null
  }
  if (
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    (await realpath(target)) !== target
  ) {
    throw new Error(`unsafe_bundle_file:${target}`)
  }
  const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const afterDirStat = await verifyAnchoredDir(anchor)
    const opened = await handle.stat()
    const afterTarget = await lstat(target)
    if (
      !sameIdentity(afterDirStat, dirStat) ||
      !opened.isFile() ||
      opened.nlink !== 1 ||
      !sameIdentity(opened, afterTarget) ||
      (await realpath(target)) !== target
    ) {
      throw new Error(`unsafe_bundle_file:${target}`)
    }
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}

export async function writeAnchoredFile(
  anchor: AnchoredDir,
  name: string,
  content: string
): Promise<void> {
  assertSafeName(name)
  const dirStat = await verifyAnchoredDir(anchor)
  const target = join(anchor.path, name)
  const existing = await lstat(target).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (
    existing &&
    (existing.isSymbolicLink() ||
      !existing.isFile() ||
      existing.nlink !== 1 ||
      (await realpath(target)) !== target)
  ) {
    throw new Error(`unsafe_bundle_target:${target}`)
  }
  // Re-verify parent chain immediately before open; never pass O_TRUNC before handle verification.
  const preOpenDirStat = await verifyAnchoredDir(anchor)
  if (!sameIdentity(preOpenDirStat, dirStat)) {
    throw new Error(`linked_bundle_dir:${anchor.path}`)
  }
  const createFlags = existing
    ? constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0)
    : constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)
  const handle = await open(target, createFlags, 0o600)
  try {
    const afterDirStat = await verifyAnchoredDir(anchor)
    const opened = await handle.stat()
    const afterTarget = await lstat(target)
    if (
      !sameIdentity(afterDirStat, dirStat) ||
      !opened.isFile() ||
      opened.nlink !== 1 ||
      (existing && !sameIdentity(opened, existing)) ||
      !sameIdentity(opened, afterTarget) ||
      (await realpath(target)) !== target
    ) {
      throw new Error(`unsafe_bundle_target:${target}`)
    }
    const bytes = Buffer.from(content, 'utf8')
    await handle.truncate(0)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset, offset)
      if (bytesWritten <= 0) {
        throw new Error(`short_bundle_write:${target}`)
      }
      offset += bytesWritten
    }
  } finally {
    await handle.close()
  }
}

export async function pruneAnchoredFolders(
  anchor: AnchoredDir,
  expected: ReadonlySet<string>
): Promise<void> {
  const dirStat = await verifyAnchoredDir(anchor)
  const entries = await readdir(anchor.path, { withFileTypes: true })
  for (const entry of entries) {
    if (expected.has(entry.name)) {
      continue
    }
    assertSafeName(entry.name)
    const currentDirStat = await verifyAnchoredDir(anchor)
    if (!sameIdentity(currentDirStat, dirStat)) {
      throw new Error(`linked_bundle_dir:${anchor.path}`)
    }
    const child = join(anchor.path, entry.name)
    const stat = await lstat(child)
    if (stat.isSymbolicLink() || (await realpath(child)) !== child) {
      throw new Error(`linked_bundle_prune_target:${child}`)
    }
    if (stat.isDirectory()) {
      await assertTreeUnlinked(child, 0)
    }
    const finalDirStat = await verifyAnchoredDir(anchor)
    if (!sameIdentity(finalDirStat, dirStat)) {
      throw new Error(`linked_bundle_dir:${anchor.path}`)
    }
    await rm(child, { recursive: true, force: true })
  }
}
