import { lstat, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  invalidateAuthorizedRootsCache,
  registerCreatedWorktreeRoot,
  registerWorktreeRootsForRepo
} from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../../runtime/construction/test-context/runtime-store-partial-fixture'
import { authorizeObsidianFolder } from './session'
import { VaultError } from './vault'

async function scratch() {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'obsidian-scope-'))
  onTestFinished(() => rm(base, { recursive: true, force: true }))
  return base
}

async function expectedPin(directory: string) {
  const { dev, ino, birthtimeMs } = await lstat(directory)
  return { directory, identity: [dev, ino, birthtimeMs].join(':') }
}

function worktrees(base: string) {
  const repo: Repo = {
    id: 'anchor',
    path: join(base, 'anchor'),
    kind: 'folder',
    displayName: 'anchor',
    badgeColor: '#000000',
    addedAt: 0
  }
  const repos = [repo]
  const store = partialRuntimeStore({ getRepos: () => repos })
  const register = (...roots: string[]) =>
    registerWorktreeRootsForRepo(store, repo, [repo.path, ...roots])
  onTestFinished(() => registerWorktreeRootsForRepo(store, repo, []))
  return { store, register, repo, repos }
}

function workspace(folderPath: string) {
  const folders = [storeFolderWorkspace({ id: 'one', projectGroupId: 'group', folderPath })]
  const store = partialRuntimeStore({ getFolderWorkspaces: () => folders })
  return { store, folders }
}

test('pins only existing folders within the current folder workspace', async () => {
  const base = await scratch()
  const folderPath = join(base, 'Selected')
  const unrelated = join(base, 'Selected-other')
  await mkdir(folderPath)
  await mkdir(unrelated)
  const { store, folders } = workspace(folderPath)

  expect(await authorizeObsidianFolder(store, folderPath)).toEqual(await expectedPin(folderPath))
  await expect(authorizeObsidianFolder(store, unrelated)).rejects.toThrow(VaultError)
  await expect(authorizeObsidianFolder(store, join(folderPath, 'Missing'))).rejects.toMatchObject({
    code: 'ENOENT'
  })
  folders.length = 0
  await expect(authorizeObsidianFolder(store, folderPath)).rejects.toThrow(VaultError)
})

test('a worktree registration authorizes descendants only until it is withdrawn', async () => {
  const base = await scratch()
  const { store, register } = worktrees(base)
  const root = join(base, 'Linked')
  const child = join(root, 'Research')
  await mkdir(child, { recursive: true })
  register(root)
  expect(await authorizeObsidianFolder(store, child)).toEqual(await expectedPin(child))
  register()
  await expect(authorizeObsidianFolder(store, child)).rejects.toThrow(VaultError)
})

test.each(['removed', 'remote-only'])(
  'a recovered root stays revoked after its %s owner returns',
  async (change) => {
    const base = await scratch()
    const { store, register, repo, repos } = worktrees(base)
    const recovered = join(base, 'Recovered')
    await mkdir(repo.path)
    await mkdir(recovered)
    register()
    registerCreatedWorktreeRoot(store, repo, recovered)
    const pin = await expectedPin(recovered)
    expect(await authorizeObsidianFolder(store, recovered)).toEqual(pin)

    repos.length = 0
    if (change === 'remote-only') {
      repos.push({ ...repo, connectionId: 'remote' })
    }
    invalidateAuthorizedRootsCache()
    await expect(authorizeObsidianFolder(store, recovered)).rejects.toThrow(VaultError)
    repos.splice(0, repos.length, repo)
    invalidateAuthorizedRootsCache()
    register()
    await expect(authorizeObsidianFolder(store, recovered)).rejects.toThrow(VaultError)
    register(recovered)
    expect(await authorizeObsidianFolder(store, recovered)).toEqual(pin)
  }
)

test('an unlisted path is refused before resolving an invalid ancestor', async () => {
  const base = await scratch()
  const { store, register } = worktrees(base)
  const file = join(base, 'Unlisted')
  await writeFile(file, '')
  register()
  await expect(authorizeObsidianFolder(store, join(file, 'Child'))).rejects.toThrow(VaultError)
})

test('a registered root with mixed Unicode normalization covers the same directory and its child', async () => {
  const base = await scratch()
  const { store, register } = worktrees(base)
  const path = join(base, 'Café서울')
  await mkdir(join(path, 'Child'), { recursive: true })
  const selected = await realpath(path)
  const mixed = join(base, `Café${'서울'.normalize('NFD')}`)
  // Model a folding filesystem on hosts where the two spellings are distinct.
  try {
    await symlink(selected, mixed, 'junction')
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
  register(mixed)
  for (const directory of [selected, join(selected, 'Child')]) {
    expect(await authorizeObsidianFolder(store, directory)).toEqual(await expectedPin(directory))
  }
})

test('Unicode-equivalent roots must identify the same directory as the selection', async () => {
  const base = await scratch()
  const { store, register } = worktrees(base)
  const path = join(base, '서울')
  await mkdir(path)
  const selected = await realpath(path)
  const decomposed = '서울'.normalize('NFD')
  const alternate = join(base, basename(selected) === decomposed ? '서울' : decomposed)
  const createdSibling = await mkdir(alternate, { recursive: true })
  register(alternate)
  for (const scope of [workspace(alternate).store, store]) {
    if (createdSibling) {
      await expect(authorizeObsidianFolder(scope, selected)).rejects.toThrow(VaultError)
    } else {
      expect(await authorizeObsidianFolder(scope, selected)).toEqual(await expectedPin(selected))
    }
  }
})
