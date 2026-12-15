import { lstat, rename, realpath } from 'node:fs/promises'
import { join } from 'node:path'

async function existing(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return
    }
    throw error
  }
}

// Move each private directory intact so SQLite recovery files stay beside their databases.
export async function profileFolder(directory: string, name: 'loupist' | 'loupist-asset-cache') {
  const path = join(directory, name)
  if (!(await existing(path))) {
    const legacy = join(directory, name === 'loupist' ? 'aie' : 'aie-asset-cache')
    const stat = await existing(legacy)
    if (stat) {
      if (
        !stat.isDirectory() ||
        (await realpath(legacy)) !== legacy ||
        (process.platform !== 'win32' && stat.uid !== process.getuid?.())
      ) {
        throw new Error('Unsafe profile directory')
      }
      await rename(legacy, path)
    }
  }
  return path
}
