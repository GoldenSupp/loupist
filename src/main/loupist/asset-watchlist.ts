import { profileFolder } from './profile-folders'
import { profileStorage } from './storage/client'
import { constants } from 'node:fs'
import { lstat, mkdir, open } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { isSafeOwnedDirectory } from '../../shared/secure-storage/owned-private-directory'
import {
  hardenWindowsCredentialPath,
  readPrivateWindowsCredentialFile
} from '../../shared/secure-storage/windows-credential-file-io'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'

const maxBytes = 1024 * 1024
export const assetText = lazyZodSchema(() =>
  z
    .string()
    .max(256)
    .refine((value) => value.isWellFormed() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))
)
export const assetFields = lazyZodSchema(() =>
  z.strictObject({
    name: assetText.refine((value) => !!value.trim()),
    market: assetText,
    currency: assetText
  })
)

export const watchlist = lazyZodSchema(() => {
  const digest = z.string().regex(/^[a-f0-9]{64}$/)
  const row = z.strictObject({
    id: z.uuid(),
    entry: assetFields,
    reference: z.strictObject({ figi: z.string().regex(/^[A-Z0-9]{12}$/), digest }).optional()
  })
  return z.strictObject({
    formatVersion: z.literal(1),
    scope: digest,
    revision: z.int().nonnegative().default(0),
    requestId: z.uuid().optional(),
    rows: z
      .array(row)
      .max(256)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length)
  })
})
export type SavedAsset = z.infer<typeof watchlist>['rows'][number]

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
      (stat.mode & 0o077) !== 0 ||
      stat.size > maxBytes
    ) {
      throw new Error('Invalid watchlist file')
    }
    const bytes = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await file.read(bytes)
    if (bytesRead !== stat.size) {
      throw new Error('Watchlist changed')
    }
    return bytes.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

export class StaleRevision extends Error {}

export async function accessWatchlist(
  directory: string,
  scope: string,
  current: () => boolean,
  requestId: string,
  update?: (rows: SavedAsset[]) => void,
  expectedRevision?: number
) {
  if (!current() || !isAbsolute(directory) || !/^[a-f0-9]{64}$/.test(scope)) {
    throw new Error('Denied')
  }
  const folder = await profileFolder(directory, 'loupist-watchlists')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  if (
    !isSafeOwnedDirectory(await lstat(folder)) ||
    (process.platform === 'win32' && !(await hardenWindowsCredentialPath(folder, true)))
  ) {
    throw new Error('Invalid watchlist directory')
  }
  const path = join(folder, `${scope}.json`)
  return withFileTransactionLock(path, async () => {
    if (!current()) {
      throw new Error('Denied')
    }
    const storage = profileStorage(directory)
    const record = { family: 'watch' as const, scope }
    const { body: bytes, version } = await storage.read(record, current, async () => {
      const bytes = await load(path)
      if (
        bytes &&
        watchlist.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
          .scope !== scope
      ) {
        throw new Error('denied')
      }
      return bytes
    })
    const book = watchlist.parse(
      bytes === null
        ? { formatVersion: 1, scope, rows: [] }
        : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    )
    if (!current() || book.scope !== scope) {
      throw new Error('Denied')
    }
    if (update) {
      if (expectedRevision !== undefined && expectedRevision !== book.revision) {
        throw new StaleRevision()
      }
      update(book.rows)
      book.revision++
      book.requestId = requestId
      const contents = JSON.stringify(watchlist.parse(book))
      if (Buffer.byteLength(contents) > maxBytes) {
        throw new Error('Watchlist unavailable')
      }
      await storage.write(record, version, Buffer.from(contents), current)
    }
    return book
  })
}
