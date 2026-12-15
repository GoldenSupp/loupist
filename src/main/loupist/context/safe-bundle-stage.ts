import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, realpath, rename, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type BundleFileSpec,
  type FileStats,
  type VerifiedDir,
  assertSafeName,
  errnoCode,
  sameIdentity,
  verifyBundleContentsReadOnly,
  verifyCanonicalDir
} from './safe-bundle-fs'

export type StageDirHandle = Readonly<{
  rootReal: string
  bundleBase: VerifiedDir
  path: string
  stat: FileStats
}>

async function verifyStageRoot(stage: StageDirHandle): Promise<string> {
  await verifyCanonicalDir(stage.rootReal)
  const baseStat = await verifyCanonicalDir(stage.bundleBase.path)
  const stageStat = await verifyCanonicalDir(stage.path)
  if (!sameIdentity(baseStat, stage.bundleBase.stat) || !sameIdentity(stageStat, stage.stat)) {
    throw new Error(`linked_bundle_dir:${stage.path}`)
  }
  return stage.path
}

async function verifyStageChain(
  stage: StageDirHandle,
  segments: readonly string[]
): Promise<string> {
  let current = await verifyStageRoot(stage)
  for (const segment of segments) {
    assertSafeName(segment)
    current = join(current, segment)
    await verifyCanonicalDir(current)
  }
  return current
}

export async function createExclusiveStageDir(
  rootReal: string,
  bundleBase: VerifiedDir
): Promise<StageDirHandle> {
  await verifyCanonicalDir(rootReal)
  const baseStat = await verifyCanonicalDir(bundleBase.path)
  if (!sameIdentity(baseStat, bundleBase.stat)) {
    throw new Error(`linked_bundle_dir:${bundleBase.path}`)
  }
  const stagePath = await mkdtemp(join(bundleBase.path, '.stage-'))
  const curBaseStat = await verifyCanonicalDir(bundleBase.path)
  if (!sameIdentity(curBaseStat, bundleBase.stat)) {
    throw new Error(`linked_bundle_dir:${bundleBase.path}`)
  }
  const stageStat = await verifyCanonicalDir(stagePath)
  if ((await realpath(join(stagePath, '..'))) !== bundleBase.path) {
    throw new Error(`linked_bundle_dir:${bundleBase.path}`)
  }
  return { rootReal, bundleBase, path: stagePath, stat: stageStat }
}

export async function createStageDir(
  stage: StageDirHandle,
  segments: readonly string[]
): Promise<string> {
  if (segments.length === 0) {
    return verifyStageRoot(stage)
  }
  const leaf = segments.at(-1)
  if (!leaf) {
    throw new Error(`unsafe_bundle_name:${leaf}`)
  }
  assertSafeName(leaf)
  const parentPath = await verifyStageChain(stage, segments.slice(0, -1))
  const target = join(parentPath, leaf)
  await mkdir(target, { mode: 0o700 })
  await verifyStageChain(stage, segments)
  return target
}

export async function writeStageFile(
  stage: StageDirHandle,
  dirSegments: readonly string[],
  name: string,
  content: string
): Promise<void> {
  assertSafeName(name)
  const parentPath = await verifyStageChain(stage, dirSegments)
  const target = join(parentPath, name)
  const handle = await open(
    target,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0),
    0o600
  )
  try {
    await verifyStageChain(stage, dirSegments)
    const opened = await handle.stat()
    const afterTarget = await lstat(target)
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      !sameIdentity(opened, afterTarget) ||
      (await realpath(target)) !== target
    ) {
      throw new Error(`unsafe_bundle_target:${target}`)
    }
    const bytes = Buffer.from(content, 'utf8')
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

export async function publishStagedBundle(input: {
  stage: StageDirHandle
  targetDirName: string
  expectedDirs: readonly (readonly string[])[]
  expectedFiles: readonly BundleFileSpec[]
}): Promise<string> {
  const { stage, targetDirName, expectedDirs, expectedFiles } = input
  assertSafeName(targetDirName)
  await verifyStageRoot(stage)
  await verifyBundleContentsReadOnly(stage.path, expectedDirs, expectedFiles)
  const targetPath = join(stage.bundleBase.path, targetDirName)
  const existing = await lstat(targetPath).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (existing) {
    throw new Error(`bundle_already_exists:${targetPath}`)
  }
  await verifyStageRoot(stage)
  try {
    await rename(stage.path, targetPath)
  } catch (error) {
    const code = errnoCode(error)
    if (code === 'EEXIST' || code === 'ENOTEMPTY' || code === 'EISDIR') {
      throw new Error(`bundle_already_exists:${targetPath}`)
    }
    throw error
  }
  const baseAfter = await verifyCanonicalDir(stage.bundleBase.path)
  const publishedStat = await verifyCanonicalDir(targetPath)
  if (!sameIdentity(baseAfter, stage.bundleBase.stat) || !sameIdentity(publishedStat, stage.stat)) {
    throw new Error(`linked_bundle_dir:${targetPath}`)
  }
  return targetPath
}

export async function cleanupStageDirSafely(
  stage: StageDirHandle,
  createdDirs: readonly (readonly string[])[],
  createdFiles: readonly (readonly string[])[]
): Promise<void> {
  await verifyStageRoot(stage)
  for (const segments of createdFiles.toReversed()) {
    const parent = await verifyStageChain(stage, segments.slice(0, -1))
    const name = segments.at(-1)
    if (!name) {
      continue
    }
    assertSafeName(name)
    const filePath = join(parent, name)
    const stat = await lstat(filePath).catch((err: unknown) =>
      errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
    )
    if (!stat) {
      continue
    }
    if (
      stat.isSymbolicLink() ||
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (await realpath(filePath)) !== filePath
    ) {
      throw new Error(`unsafe_bundle_file:${filePath}`)
    }
    await unlink(filePath)
  }
  const dirsDeepestFirst = [...createdDirs].toSorted((a, b) => b.length - a.length)
  for (const segments of dirsDeepestFirst) {
    const dirPath = await verifyStageChain(stage, segments).catch(() => null)
    if (dirPath) {
      await rmdir(dirPath)
    }
  }
  await verifyStageRoot(stage)
  await rmdir(stage.path)
}
