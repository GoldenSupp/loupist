import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'

function errnoCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : undefined
}

function assertSafeName(name: string): void {
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name)) {
    throw new Error(`unsafe_bundle_name:${name}`)
  }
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

export async function ensureVerifiedDir(parentReal: string, segment: string): Promise<string> {
  assertSafeName(segment)
  const target = join(parentReal, segment)
  let info = await lstat(target).catch((err: unknown) =>
    errnoCode(err) === 'ENOENT' ? null : Promise.reject(err)
  )
  if (!info) {
    await mkdir(target, { mode: 0o700 }).catch((err: unknown) => {
      if (errnoCode(err) !== 'EEXIST') {
        throw err
      }
    })
    info = await lstat(target)
  }
  if (info.isSymbolicLink() || !info.isDirectory() || (await realpath(target)) !== target) {
    throw new Error(`linked_bundle_dir:${target}`)
  }
  return target
}

export async function assertNoLinkedEntries(dirReal: string, depth = 0): Promise<void> {
  if (depth > 4) {
    throw new Error(`bundle_depth_exceeded:${dirReal}`)
  }
  const dirStat = await lstat(dirReal)
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory() || (await realpath(dirReal)) !== dirReal) {
    throw new Error(`linked_bundle_dir:${dirReal}`)
  }
  const entries = await readdir(dirReal, { withFileTypes: true })
  for (const entry of entries) {
    assertSafeName(entry.name)
    const child = join(dirReal, entry.name)
    const stat = await lstat(child)
    if (stat.isSymbolicLink() || (await realpath(child)) !== child) {
      throw new Error(`linked_bundle_entry:${child}`)
    }
    if (stat.isDirectory()) {
      await assertNoLinkedEntries(child, depth + 1)
    } else if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error(`unsafe_bundle_entry:${child}`)
    }
  }
}

export async function readVerifiedFile(dirReal: string, name: string): Promise<string | null> {
  assertSafeName(name)
  const target = join(dirReal, name)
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
    const opened = await handle.stat()
    if (!opened.isFile() || opened.nlink !== 1) {
      throw new Error(`unsafe_bundle_file:${target}`)
    }
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}

export async function writeVerifiedFile(
  dirReal: string,
  name: string,
  content: string
): Promise<void> {
  assertSafeName(name)
  const target = join(dirReal, name)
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
  const handle = await open(
    target,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0),
    0o600
  )
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || opened.nlink !== 1) {
      throw new Error(`unsafe_bundle_target:${target}`)
    }
    await handle.writeFile(content, 'utf8')
  } finally {
    await handle.close()
  }
}

export async function pruneUnexpectedFolders(
  dirReal: string,
  expected: ReadonlySet<string>
): Promise<void> {
  const entries = await readdir(dirReal, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (expected.has(entry.name)) {
      continue
    }
    assertSafeName(entry.name)
    const child = join(dirReal, entry.name)
    const stat = await lstat(child)
    if (stat.isSymbolicLink() || (await realpath(child)) !== child) {
      throw new Error(`linked_bundle_prune_target:${child}`)
    }
    if (stat.isDirectory()) {
      await assertNoLinkedEntries(child)
    }
    await rm(child, { recursive: true, force: true })
  }
}
