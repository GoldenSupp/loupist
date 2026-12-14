import { mkdir, mkdtemp, rm, writeFile, link, symlink, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { markdown, mount } from './markdown'
import { sources } from './sources'

it('keeps the native workspace assignment beside a mounted source and strips server credentials', () => {
  const server = {
    id: 'native',
    name: 'Graph',
    transport: 'http' as const,
    detail: 'secret',
    agentsOff: [],
    workspaces: { on: ['folder:one'], off: [], later: false },
    remote: true,
    sharedProcess: false
  }
  expect(sources('folder:one', [], [server])).toEqual([
    { id: 'builtin', kind: 'builtin', name: 'World · Lens', status: 'default' },
    { id: 'mcp:native', kind: 'mcp', name: 'Graph', status: 'native MCP' }
  ])
  expect(sources('folder:two', [], [server])).toHaveLength(1)
})
it('rejects escapes, swaps, changed citations and mid-scan revocation on a nested Unicode vault', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loupist-md-'))
  const folder = join(root, 'vault')
  try {
    await mkdir(join(folder, '리서치'), { recursive: true })
    const note = join(folder, '리서치', '자료.md')
    await writeFile(note, 'one\n검증됨\nthree')
    for (let i = 0; i < 135; i++) {
      await writeFile(join(folder, `${i}.md`), 'unrelated')
    }
    await writeFile(join(root, 'outside.md'), '검증됨')
    await link(join(root, 'outside.md'), join(folder, 'hard.md'))
    if (process.platform !== 'win32') {
      await symlink(join(root, 'outside.md'), join(folder, 'escape.md'))
    }
    const selected = await mount(folder)
    const controller = new AbortController()
    const reader = markdown(selected, controller.signal, () => true)
    const { hits } = await reader.search('검증됨')
    expect(hits).toHaveLength(1)
    const hit = hits[0]
    expect(await reader.read(hit.objectId, hit.revision, '2-2')).toMatchObject({
      text: '검증됨',
      start: 2,
      end: 2
    })
    await expect(reader.read(Buffer.from('../outside.md').toString('base64url'))).rejects.toThrow()
    await writeFile(note, 'replacement')
    await expect(reader.read(hit.objectId, hit.revision)).rejects.toThrow('stale')
    const pending = reader.search('replacement')
    controller.abort()
    await expect(pending).rejects.toThrow()
    await rename(folder, `${folder}-removed`)
    await mkdir(folder)
    await expect(
      markdown(selected, new AbortController().signal, () => true).search('')
    ).rejects.toThrow('revoked')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
