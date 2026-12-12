import {
  link,
  mkdir,
  mkdtemp,
  realpath,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, onTestFinished, test } from 'vitest'
import { registerObsidianTool, type ObsidianHost } from './obsidian-tool'
import { pinLocalFolder, type VaultRoute } from './vault'

const text = '---\ntags: [equity]\nowner: HIDDEN\n---\n#연구 [[Private/Secret]]\nRevenue up'
const scope = { label: 'Selected', source: 'one', folder: 'Research' }

async function fixture() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'obsidian-')))
  const directory = join(base, 'Research')
  await mkdir(directory)
  await writeFile(join(directory, 'Note.md'), text)
  const controller = new AbortController()
  const local = {
    ...scope,
    ...(await pinLocalFolder(directory)),
    id: 'files',
    kind: 'local' as const,
    signal: controller.signal
  }
  const routes: VaultRoute[] = []
  const host: ObsidianHost = {
    routes: () => routes,
    confirm: async (_, request) => request.action === 'connect'
  }
  const server = new McpServer({ name: 'host', version: '1' })
  const agent = new Client({ name: 'agent', version: '1' })
  onTestFinished(async () => {
    await agent.close()
    await server.close()
    await rm(base, { recursive: true, force: true })
  })
  registerObsidianTool(server, host)
  const [clientTransport, transport] = InMemoryTransport.createLinkedPair()
  await server.connect(transport)
  await agent.connect(clientTransport)
  async function run(action: string, route?: string, args: Record<string, unknown> = {}) {
    const result = await agent.callTool({
      name: 'loupist_obsidian',
      arguments: { action, route, ...args }
    })
    if (!Array.isArray(result.content) || result.content[0].type !== 'text') {
      throw new Error('missing result')
    }
    const message = result.content[0].text
    if (result.isError) {
      throw new Error(message)
    }
    return JSON.parse(message)
  }
  return { base, directory, local, controller, routes, host, run }
}

function plugin() {
  const state = { connected: true, supported: true, wrongPath: false, afterRead: () => {} }
  const controller = new AbortController()
  const route: VaultRoute = {
    ...scope,
    id: 'plugin',
    kind: 'mcp',
    server: 'selected',
    signal: controller.signal,
    serverId: 'selected-id',
    status: () => ({
      name: 'selected',
      source: 'orca',
      orca: { id: 'selected-id', signsIn: false, url: null },
      status: state.connected ? 'connected' : 'failed'
    }),
    client: {
      listTools: async () => ({
        tools: ['vault_list', state.supported ? 'vault_read' : 'read_note', 'vault_write'].map(
          (name) => ({
            name,
            inputSchema: {
              type: 'object' as const,
              properties: { path: { type: 'string' } },
              required: name === 'vault_list' ? [] : ['path']
            },
            annotations: { readOnlyHint: name !== 'vault_write', destructiveHint: false }
          })
        )
      }),
      callTool: async ({ name, arguments: args }) => {
        const payload =
          name === 'vault_list' && args?.path === 'Research'
            ? { files: ['Note.md', 'Folder/', '../Outside.md', '.obsidian/', 'Folder/Secret.md'] }
            : name === 'vault_read' && args?.path === 'Research/Note.md'
              ? {
                  path: state.wrongPath ? 'Private/Secret.md' : args.path,
                  content: text,
                  backlinks: ['NEVER_RETURN.md']
                }
              : null
        if (!payload) {
          throw new Error('NEVER_RETURN')
        }
        if (name === 'vault_read') {
          state.afterRead()
        }
        return { content: [{ type: 'text' as const, text: JSON.stringify(payload) }] }
      }
    }
  }
  return { route, state, controller }
}

test('no implicit selection, scoped sample omits property values, links and note bodies', async () => {
  const { run, routes, directory, local } = await fixture()
  expect(await run('discover')).toEqual({ choices: [] })
  routes.push(local)
  await mkdir(join(directory, 'Child'))
  await writeFile(join(directory, 'Child', 'Secret.md'), 'never searchable')
  await mkdir(join(directory, '.obsidian'))
  await writeFile(join(directory, '.private.md'), 'never searchable')
  await expect(run('read', 'files', { name: 'Note.md' })).rejects.toThrow('connect_first')
  const result = await run('inspect', 'files')
  expect(result.folders).toEqual(['Child/'])
  expect(result.sample).toEqual([
    { name: 'Note.md', properties: ['tags', 'owner'], tags: ['equity', '연구'], wikilinks: 1 }
  ])
  expect(JSON.stringify(result)).not.toMatch(/Secret|HIDDEN|private|Revenue|\.obsidian|\/tmp\//)
  await run('connect', 'files')
  expect((await run('search', 'files', { query: 'never searchable' })).hits).toHaveLength(0)
  await expect(run('preview', 'files', { name: 'New.md', content: 'new' })).rejects.toThrow(
    'read_only'
  )
})

test('two routes share citation identity, never switch or inherit writes when MCP fails', async () => {
  const { run, routes, local } = await fixture()
  const { route, state } = plugin()
  routes.push({ ...local, allowCreate: true }, route)
  await expect(run('inspect')).rejects.toThrow('choose_route')
  await run('connect', 'files')
  const localHit = (await run('search', 'files', { query: 'revenue' })).hits[0]
  expect(localHit).toMatchObject({
    source: 'one',
    path: 'Research/Note.md',
    line: 6,
    route: 'files'
  })
  await expect(run('connect', 'plugin')).rejects.toThrow('disconnect_first')
  await run('disconnect', 'files')
  await run('connect', 'plugin')
  const result = await run('read', 'plugin', { name: 'Note.md', line: 6 })
  expect(result.citation).toMatchObject({
    source: 'one',
    path: 'Research/Note.md',
    sha256: localHit.sha256,
    line: 6
  })
  expect(result.excerpt).toBe('Revenue up')
  expect(JSON.stringify(result)).not.toContain('NEVER_RETURN')
  const sample = await run('inspect', 'plugin')
  expect(sample.folders).toEqual(['Folder/'])
  expect(sample.sample).toHaveLength(1)
  await expect(run('preview', 'plugin', { name: 'New.md', content: 'new' })).rejects.toThrow(
    'read_only'
  )
  state.connected = false
  await expect(run('read', 'plugin', { name: 'Note.md' })).rejects.toThrow('server_unavailable')
  await expect(run('read', 'files', { name: 'Note.md' })).rejects.toThrow('connect_first')
})

test('unknown tools, mismatched responses and revocation mid-read fail closed', async () => {
  const { run, routes } = await fixture()
  const { route, state, controller } = plugin()
  routes.push(route)
  state.supported = false
  await expect(run('inspect', 'plugin')).rejects.toThrow('unsupported_tools')
  state.supported = true
  await run('connect', 'plugin')
  state.wrongPath = true
  await expect(run('read', 'plugin', { name: 'Note.md' })).rejects.toThrow('wrong_note')
  state.wrongPath = false
  state.afterRead = () => controller.abort()
  await expect(run('read', 'plugin', { name: 'Note.md' })).rejects.toThrow('revoked')
  expect(await run('discover')).toEqual({ choices: [] })
})

test('denies traversal, alternate streams, links, hidden files and a replaced scope', async () => {
  const { run, base, directory, routes, local } = await fixture()
  routes.push({ ...local, allowCreate: true })
  const outside = join(base, 'Private.md')
  await writeFile(outside, 'outside')
  await symlink(outside, join(directory, 'Link.md'))
  await link(outside, join(directory, 'Hardlink.md'))
  await run('connect', 'files')
  for (const name of [
    '../Private.md',
    '..\\Private.md',
    '/Private.md',
    'C:Private.md',
    '%2e%2e%2fPrivate.md',
    '.obsidian/Private.md',
    '.private.md',
    'Nested/Note.md'
  ]) {
    await expect(run('read', 'files', { name })).rejects.toThrow('outside_scope')
    await expect(run('preview', 'files', { name, content: 'x' })).rejects.toThrow()
  }
  for (const name of ['Link.md', 'Hardlink.md']) {
    await expect(run('read', 'files', { name })).rejects.toThrow('unreadable_note')
  }
  await rename(directory, `${directory}-old`)
  await mkdir(directory)
  await writeFile(join(directory, 'Note.md'), 'replacement')
  await expect(run('read', 'files', { name: 'Note.md' })).rejects.toThrow('folder_changed')
})

test('exact preview, one use, explicit host decision, no-clobber retries and conflicts', async () => {
  const { run, directory, routes, local, host } = await fixture()
  routes.push({ ...local, allowCreate: true })
  await run('connect', 'files')
  const draft = { name: 'New.md', content: 'Approved' }
  const plan = () => run('preview', 'files', draft)
  const create = (preview: string) => run('create', 'files', { preview })
  const first = await plan()
  expect(await readdir(directory)).toEqual(['Note.md'])
  await expect(create(first.preview)).rejects.toThrow('declined')
  host.confirm = async (_, req) =>
    req.action === 'create' && req.name === 'New.md' && req.content === 'Approved'
  await expect(create(first.preview)).rejects.toThrow('preview_required')
  const second = await plan()
  expect((await create(second.preview)).status).toBe('created')
  expect((await create((await plan()).preview)).status).toBe('unchanged')
  const preview = await plan()
  await writeFile(join(directory, 'New.md'), 'someone else')
  await expect(create(preview.preview)).rejects.toThrow('conflict')
  expect(await readFile(join(directory, 'New.md'), 'utf8')).toBe('someone else')
})

test('revocation during confirmation prevents creation', async () => {
  const { run, directory, routes, local, controller, host } = await fixture()
  routes.push({ ...local, allowCreate: true })
  await run('connect', 'files')
  const { preview } = await run('preview', 'files', { name: 'New.md', content: 'draft' })
  host.confirm = async () => {
    controller.abort()
    return true
  }
  await expect(run('create', 'files', { preview })).rejects.toThrow('revoked')
  expect(await readdir(directory)).toEqual(['Note.md'])
})

test('disconnect during setup cancels an outstanding approval', async () => {
  const { routes, local, host, run } = await fixture()
  routes.push(local)
  host.confirm = async () => {
    await run('disconnect', 'files')
    return true
  }
  await expect(run('connect', 'files')).rejects.toThrow('revoked')
  await expect(run('read', 'files', { name: 'Note.md' })).rejects.toThrow('connect_first')
})

test('sampling and literal search report truncation and cap disclosure', async () => {
  const { routes, local, run, directory } = await fixture()
  routes.push(local)
  for (let i = 0; i < 24; i++) {
    await writeFile(join(directory, `${i}.md`), 'literal .*')
  }
  const sample = await run('inspect', 'files')
  expect(sample.sample).toHaveLength(3)
  expect(sample.limited).toBe(true)
  await run('connect', 'files')
  const result = await run('search', 'files', { query: '.*' })
  expect(result.hits).toHaveLength(8)
  expect(result.limited).toBe(true)
  expect(await run('search', 'files', { query: '^literal' })).toEqual({
    hits: [],
    searched: 20,
    limited: true
  })
})

test('new vault grant creates only the selected empty folder, never grants parent access', async () => {
  const { run, directory, routes, local, host } = await fixture()
  routes.push({ ...local, kind: 'new-vault', folder: '', name: 'Selected' })
  await expect(run('inspect', 'files')).rejects.toThrow('outside_scope')
  const { preview } = await run('preview', 'files')
  expect(await readdir(directory)).toEqual(['Note.md'])
  host.confirm = async () => true
  expect((await run('create', 'files', { preview })).status).toBe('created')
  expect(await readdir(join(directory, 'Selected'))).toEqual([])
  const retry = await run('preview', 'files')
  await expect(run('create', 'files', { preview: retry.preview })).rejects.toThrow('conflict')
})
