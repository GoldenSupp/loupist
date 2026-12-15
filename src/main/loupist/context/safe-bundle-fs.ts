import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'

export type FileStats = Awaited<ReturnType<typeof lstat>>
export type BundleFileSpec = Readonly<{ segments: readonly string[]; content: string }>
export type VerifiedDir = Readonly<{ path: string; stat: FileStats }>

export function errnoCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : undefined
}

export function sameIdentity(a: FileStats, b: FileStats): boolean {
  return a.dev === b.dev && a.ino === b.ino
}

export function assertSafeName(name: string): void {
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name)) {
    throw new Error(`unsafe_bundle_name:${name}`)
  }
}

export async function verifyCanonicalDir(dirPath: string): Promise<FileStats> {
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

export async function ensureVerifiedBundleBase(
  rootReal: string,
  name: string
): Promise<VerifiedDir> {
  assertSafeName(name)
  await verifyCanonicalDir(rootReal)
  const target = join(rootReal, name)
  const existing = await lstat(target).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (!existing) {
    await mkdir(target, { mode: 0o700 }).catch((err: unknown) => {
      if (errnoCode(err) !== 'EEXIST') {
        throw err
      }
    })
  }
  return { path: target, stat: await verifyCanonicalDir(target) }
}

function relKey(segments: readonly string[]): string {
  return segments.join('\0')
}

async function scanVerifiedTree(
  dirReal: string,
  prefix: readonly string[],
  expectedDirs: ReadonlySet<string>,
  expectedFiles: ReadonlyMap<string, string>,
  foundDirs: Set<string>,
  foundFiles: Set<string>,
  depth: number
): Promise<void> {
  if (depth > 4) {
    throw new Error(`bundle_depth_exceeded:${dirReal}`)
  }
  const entries = await readdir(dirReal, { withFileTypes: true })
  for (const entry of entries) {
    assertSafeName(entry.name)
    const child = join(dirReal, entry.name)
    const childSegments = [...prefix, entry.name]
    const key = relKey(childSegments)
    const stat = await lstat(child)
    if (stat.isSymbolicLink() || (await realpath(child)) !== child) {
      throw new Error(`linked_bundle_entry:${child}`)
    }
    if (stat.isDirectory()) {
      if (!expectedDirs.has(key)) {
        throw new Error(`unexpected_bundle_entry:${child}`)
      }
      foundDirs.add(key)
      await scanVerifiedTree(
        child,
        childSegments,
        expectedDirs,
        expectedFiles,
        foundDirs,
        foundFiles,
        depth + 1
      )
    } else if (stat.isFile() && stat.nlink === 1) {
      if (!expectedFiles.has(key)) {
        throw new Error(`unexpected_bundle_entry:${child}`)
      }
      foundFiles.add(key)
    } else {
      throw new Error(`unsafe_bundle_entry:${child}`)
    }
  }
}

async function readExactRegularFile(filePath: string): Promise<string> {
  const stat = await lstat(filePath)
  if (
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    (await realpath(filePath)) !== filePath
  ) {
    throw new Error(`unsafe_bundle_file:${filePath}`)
  }
  const handle = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const opened = await handle.stat()
    const afterTarget = await lstat(filePath)
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      !sameIdentity(opened, afterTarget) ||
      (await realpath(filePath)) !== filePath
    ) {
      throw new Error(`unsafe_bundle_file:${filePath}`)
    }
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}

export async function verifyBundleContentsReadOnly(
  targetDir: string,
  expectedDirs: readonly (readonly string[])[],
  expectedFiles: readonly BundleFileSpec[]
): Promise<FileStats> {
  const dirStat = await verifyCanonicalDir(targetDir)
  const dirKeys = new Set(expectedDirs.map(relKey))
  const fileMap = new Map(expectedFiles.map((f) => [relKey(f.segments), f.content]))
  const foundDirs = new Set<string>()
  const foundFiles = new Set<string>()
  await scanVerifiedTree(targetDir, [], dirKeys, fileMap, foundDirs, foundFiles, 0)
  if (foundDirs.size !== dirKeys.size || foundFiles.size !== fileMap.size) {
    throw new Error(`incomplete_bundle:${targetDir}`)
  }
  for (const spec of expectedFiles) {
    let cur = targetDir
    for (const seg of spec.segments.slice(0, -1)) {
      assertSafeName(seg)
      cur = join(cur, seg)
      await verifyCanonicalDir(cur)
    }
    const name = spec.segments.at(-1)
    if (!name) {
      throw new Error(`unsafe_bundle_name:${name}`)
    }
    assertSafeName(name)
    if ((await readExactRegularFile(join(cur, name))) !== spec.content) {
      throw new Error(`tampered_bundle_file:${join(cur, name)}`)
    }
  }
  const finalStat = await verifyCanonicalDir(targetDir)
  if (!sameIdentity(finalStat, dirStat)) {
    throw new Error(`linked_bundle_dir:${targetDir}`)
  }
  return finalStat
}

export async function verifyImmutableBundleReadOnly(
  rootReal: string,
  baseSegment: string,
  dirName: string,
  expectedDirs: readonly (readonly string[])[],
  expectedFiles: readonly BundleFileSpec[]
): Promise<'missing' | 'valid'> {
  assertSafeName(baseSegment)
  assertSafeName(dirName)
  await verifyCanonicalDir(rootReal)
  await verifyCanonicalDir(join(rootReal, baseSegment))
  const targetDir = join(rootReal, baseSegment, dirName)
  const existing = await lstat(targetDir).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (!existing) {
    return 'missing'
  }
  await verifyBundleContentsReadOnly(targetDir, expectedDirs, expectedFiles)
  return 'valid'
}
