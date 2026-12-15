import type { Hash } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, sep, delimiter, isAbsolute } from 'node:path'
import type { Definition } from '../../shared/rpc-contract/program-params'

export function indirectFiles(cwd: string, root: string, p: Definition) {
  const name = basename(p.command)
    .toLowerCase()
    .replace(/\.(exe|cmd)$/, '')
  const module = p.args.indexOf('-m')
  const files: string[] = []
  if (/^python[\d.]*$/.test(name) && module !== -1) {
    const spec = p.args[module + 1]
    if (spec && /^\w+(?:\.\w+)*$/.test(spec)) {
      const path = spec.split('.').join(sep)
      files.push(`${path}.py`, join(path, '__main__.py'))
      for (let dir = path; dir !== '.'; dir = dirname(dir)) {
        files.push(join(dir, '__init__.py'))
      }
    }
  }
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(name)) {
    for (let dir = cwd; ; dir = dirname(dir)) {
      files.push(join(dir, 'package.json'))
      if (dir === root || dir === dirname(dir)) {
        break
      }
    }
  }
  return files
}

export async function hashPath(hash: Hash, p: Definition, path: string) {
  hash.update(JSON.stringify(path))
  for (const dir of path.split(delimiter).filter(isAbsolute)) {
    const names =
      process.platform === 'win32'
        ? [p.command, `${p.command}.exe`, `${p.command}.cmd`]
        : [p.command]
    for (const name of names) {
      const target = await realpath(join(dir, name)).catch(() => undefined)
      if (!target) {
        continue
      }
      const info = await stat(target, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT' || error.code === 'EACCES') {
          return undefined
        }
        throw error
      })
      if (info?.isFile()) {
        hash.update(
          JSON.stringify([target, String(info.ino), String(info.size), String(info.ctimeNs)])
        )
      }
    }
  }
}
