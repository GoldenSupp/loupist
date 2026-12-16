import { lstat, readFile, writeFile } from 'node:fs/promises'

// Avoid invalidating file watchers and build caches on a no-op regeneration.
export async function writeGeneratedSkillFile(file, content) {
  const entry = await lstat(file).catch((error) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (entry) {
    if (!entry.isFile()) {
      throw new Error(`Expected a regular generated file: ${file}`)
    }
    if ((await readFile(file, 'utf8')) === content) {
      return
    }
  }
  await writeFile(file, content)
}
