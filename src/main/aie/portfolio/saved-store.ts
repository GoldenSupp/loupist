import { profileStorage } from '../../loupist/storage/client'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { isSafeOwnedDirectory } from '../../../shared/secure-storage/owned-private-directory'
import {
  hardenWindowsCredentialPath,
  readPrivateWindowsCredentialFile
} from '../../../shared/secure-storage/windows-credential-file-io'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import { digest, savedBook, type SavedOperation } from './saved-book'

const maxBytes = 1024 * 1024

async function load(path: string) {
  if (process.platform === 'win32') {
    return readPrivateWindowsCredentialFile(path, maxBytes)
  }
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  ).catch((error) => {
    if (error?.code === 'ENOENT') {
      return null
    }
    throw error
  })
  if (!file) {
    return null
  }
  try {
    const stat = await file.stat()
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.uid !== process.getuid?.() ||
      stat.mode & 0o077 ||
      stat.size > maxBytes
    ) {
      throw new Error('denied')
    }
    const buffer = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await file.read(buffer)
    if (bytesRead !== stat.size) {
      throw new Error('stale')
    }
    return buffer.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

export async function runSaved(
  directory: string,
  { scope, commit }: SavedOperation,
  current: () => boolean,
  signal?: AbortSignal,
  guard?: { family: 'watch'; scope: string; version: number }
) {
  if (
    !isAbsolute(directory) ||
    !/^[a-f0-9]{64}$/.test(scope) ||
    (await realpath(directory)) !== directory ||
    !current()
  ) {
    throw new Error('denied')
  }
  const folder = join(directory, 'aie-portfolios')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  if (
    !isSafeOwnedDirectory(await lstat(folder)) ||
    (await realpath(folder)) !== folder ||
    (process.platform === 'win32' && !(await hardenWindowsCredentialPath(folder, true)))
  ) {
    throw new Error('denied')
  }
  const path = join(folder, `${scope}.json`)
  return withFileTransactionLock(path, async () => {
    if (!current()) {
      throw new Error('denied')
    }
    const storage = profileStorage(directory)
    const record = { family: 'saved' as const, scope }
    const { body: bytes, version } = await storage.read(record, current, async () => {
      const bytes = await load(path)
      if (
        bytes &&
        savedBook.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
          .scope !== scope
      ) {
        throw new Error('denied')
      }
      return bytes
    })
    const prior = savedBook.parse(
      bytes === null
        ? { version: 1, scope, revision: 0, changedUs: 0, rows: [] }
        : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    )
    if (prior.scope !== scope || !current()) {
      throw new Error('denied')
    }
    if (!commit) {
      return prior
    }
    const next = savedBook.parse(commit.next)
    if (
      commit.expected !== digest(prior) ||
      next.scope !== scope ||
      next.revision !== prior.revision + 1 ||
      next.changedUs < prior.changedUs
    ) {
      throw new Error('stale')
    }
    const data = Buffer.from(JSON.stringify(next))
    if (data.length > maxBytes) {
      throw new Error('unavailable')
    }
    await storage.write(record, version, data, current, { signal, guard })
    return next
  })
}
