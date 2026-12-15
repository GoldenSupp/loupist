import { chmod, lstat } from 'node:fs/promises'
import { hardenWindowsCredentialPath } from '../../../shared/secure-storage/windows-credential-file-io'
import { checkFormat } from '../../aie/sqlite-format'

export async function secure(path: string, kind: 'directory' | 'database' | 'sidecar') {
  const directory = kind === 'directory'
  const info = await lstat(path)
  // macOS can return a just-unlinked WAL sidecar with no remaining directory entries.
  if (kind === 'sidecar' && info.isFile() && info.nlink === 0) {
    return
  }
  checkFormat(directory ? info.isDirectory() : info.isFile() && info.nlink === 1)
  if (process.platform === 'win32') {
    const hardened = await hardenWindowsCredentialPath(path, directory)
    if (!hardened && kind === 'sidecar' && !(await present(path))) {
      return
    }
    checkFormat(hardened)
  } else {
    checkFormat(info.uid === process.getuid?.())
    if (info.mode & 0o077) {
      await chmod(path, directory ? 0o700 : 0o600)
    }
  }
}
export async function present(path: string) {
  return lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') {
        throw error
      }
      return false
    }
  )
}
