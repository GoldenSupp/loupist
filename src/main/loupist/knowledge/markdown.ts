import { createHash, randomUUID } from 'node:crypto'
import { constants, type Stats } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { requireThat } from '../../aie/contract'

const maxBytes = 1024 * 1024
function safe(part: string) {
  return (
    !!part &&
    !part.startsWith('.') &&
    !/[\\/:\p{Cc}\p{Cf}]|[. ]$/u.test(part) &&
    !/^(?:con|aux|nul|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
  )
}
function same(a: Stats, b: { dev: number; ino: number; birthtimeMs: number }) {
  return a.dev === b.dev && a.ino === b.ino && a.birthtimeMs === b.birthtimeMs
}
export async function mount(root: string) {
  requireThat(isAbsolute(root), 'invalid_folder')
  const path = await realpath(root)
  const info = await lstat(path)
  requireThat(info.isDirectory() && info.ino !== 0, 'invalid_folder')
  const { dev, ino, birthtimeMs } = info
  return { path, dev, ino, birthtimeMs, id: randomUUID() }
}
export type Mount = Awaited<ReturnType<typeof mount>>
export function markdown(root: Mount, signal: AbortSignal, current: () => boolean) {
  function check() {
    signal.throwIfAborted()
    requireThat(current(), 'revoked')
  }
  async function verify() {
    check()
    const stat = await lstat(root.path).catch(() => undefined)
    requireThat(
      stat?.isDirectory() && same(stat, root) && (await realpath(root.path)) === root.path,
      'revoked'
    )
    check()
  }
  async function resolve(parts: string[]) {
    await verify()
    let path = root.path
    for (const part of parts) {
      requireThat(safe(part), 'invalid_path')
      path = join(path, part)
      requireThat(!(await lstat(path)).isSymbolicLink(), 'invalid_path')
    }
    const rel = relative(root.path, await realpath(path))
    requireThat(!isAbsolute(rel) && rel === parts.join(sep), 'invalid_path')
    check()
    return path
  }
  async function read(ref: string, expected?: string, lines?: string) {
    requireThat(/^[A-Za-z0-9_-]{1,4096}$/.test(ref), 'invalid_note')
    const name = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(ref, 'base64url'))
    requireThat(
      /\.md$/i.test(name) && Buffer.from(name).toString('base64url') === ref,
      'invalid_note'
    )
    const parts = name.split('/')
    const path = await resolve(parts)
    const info = await lstat(path)
    requireThat(info.isFile() && info.nlink === 1 && info.size <= maxBytes, 'invalid_note')
    const handle = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
    )
    try {
      const before = await handle.stat()
      requireThat(before.isFile() && same(before, info) && before.nlink === 1, 'invalid_note')
      const bytes = Buffer.alloc(info.size + 1)
      const { bytesRead } = await handle.read(bytes)
      const after = await handle.stat()
      const live = await lstat(await resolve(parts))
      requireThat(
        bytesRead === info.size &&
          live.nlink === 1 &&
          same(live, info) &&
          live.ctimeMs === info.ctimeMs &&
          after.ctimeMs === before.ctimeMs,
        'stale'
      )
      const data = bytes.subarray(0, bytesRead)
      const revision = createHash('sha256').update(data).digest('hex')
      requireThat(!expected || revision === expected, 'stale')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
      const rows = text.split('\n')
      const [start, end] = lines ? lines.split('-').map(Number) : [1, rows.length]
      requireThat(
        Number.isInteger(start) &&
          Number.isInteger(end) &&
          start >= 1 &&
          end >= start &&
          end <= rows.length,
        'invalid_range'
      )
      check()
      return {
        sourceId: root.id,
        generation: root.id,
        objectId: ref,
        location: name,
        revision,
        lineCount: rows.length,
        start,
        end,
        observedAt: Date.now(),
        text: rows.slice(start - 1, end).join('\n')
      }
    } finally {
      await handle.close()
      check()
    }
  }
  async function search(query: string, cursor = 0) {
    const hits: Omit<Awaited<ReturnType<typeof read>>, 'text'>[] = []
    const dirs: string[][] = [[]]
    let visited = 0,
      skipped = 0,
      scanned = 0
    const needle = query.toLowerCase()
    while (dirs.length) {
      const parts = dirs.pop()!
      const dir = await opendir(await resolve(parts))
      for await (const entry of dir) {
        check()
        if (!safe(entry.name) || entry.isSymbolicLink()) {
          continue
        }
        const path = [...parts, entry.name]
        if (entry.isDirectory()) {
          if (path.length <= 64) {
            dirs.push(path)
          } else {
            skipped++
          }
          continue
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md') || visited++ < cursor) {
          continue
        }
        try {
          const note = await read(Buffer.from(path.join('/')).toString('base64url'))
          check()
          const { text, ...meta } = note
          const line = text.split('\n').findIndex((row) => row.toLowerCase().includes(needle)) + 1
          if (line || note.location.toLowerCase().includes(needle)) {
            hits.push({ ...meta, start: line || 1, end: line || 1 })
          }
        } catch {
          await verify()
          skipped++
        }
        if (++scanned >= 256 || hits.length >= 32) {
          await verify()
          return { hits, skipped, cursor: visited }
        }
      }
    }
    await verify()
    return { hits, skipped, cursor: null }
  }
  return { read, search }
}
