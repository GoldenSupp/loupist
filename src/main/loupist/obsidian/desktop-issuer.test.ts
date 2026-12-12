import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { projectHostSetupProjectionFromRepos } from '../../../shared/project/host-setup/project-host-setup-projection'
import { folderBinding } from '../../aie/portfolio/local-folder-project'
import { notesCommand } from '../../../shared/loupist-obsidian'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../../runtime/construction/test-context/runtime-store-partial-fixture'
import {
  deliverHostMcpServers,
  sessionHostMcpDelivered
} from '../../mcp-servers/session-host-mcp-delivery'
import { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import { advanceBotToolsEpoch } from '../../bots/bot-tools-revision'
import { rememberDesktopSnapshot, desktopLaunchFor } from './desktop-launch'
import { sessionToolSources } from './session-launch'
import type { ObsidianSessionContext } from './session'
import type { DesktopOwner } from './desktop-session'
import { openLocalNotes } from './desktop-issuer'

vi.mock(
  '../../bots/tool-relay/bot-tool-relay',
  () => import('../../bots/tool-relay/bot-tool-relay-grants')
)
vi.mock('../../mcp-servers/agent-own-mcp-server-names', () => ({}))
vi.mock('../../bots/bot-home', () => ({ isBotsProjectGroup: () => false }))

async function setup(kind = 'ordinary') {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'obsidian-grant-')))
  const cancel = new AbortController()
  onTestFinished(async () => {
    cancel.abort()
    await rm(directory, { recursive: true, force: true })
  })
  await mkdir(join(directory, '.obsidian'))
  await writeFile(join(directory, 'Original.md'), 'First line\nSynthetic evidence')
  const sessionId = randomUUID()
  const record = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId }))
  record.location.workspaceId = 'folder:workspace'
  record.location.workspaceKind = 'folder'
  const listeners = new Set<() => void>()
  const writes = new Set<() => void>()
  const state = {
    evidence: 'creation-proof',
    profileId: 'profile',
    profileCreatedAt: 1,
    tabId: 'chat',
    stateDirectory: directory,
    prompts: 0,
    approved: true,
    held: false,
    blocked: false,
    profileCurrent: true,
    pause: 0
  }
  const repo = {
    id: 'orchard',
    kind: 'git' as const,
    displayName: 'Test project',
    projectGroupId: 'group',
    path: directory,
    badgeColor: 'blue',
    addedAt: 1
  }
  const { projects, setups } = projectHostSetupProjectionFromRepos([repo])
  const project = projects[0]
  const folder = storeFolderWorkspace({
    id: 'workspace',
    projectGroupId: 'group',
    projectId: project.id,
    creatorProvenance: { kind: 'host' },
    createdAt: 1,
    folderPath: directory
  })
  folder.localProjectBinding = folderBinding(folder, state.evidence)
  const store = partialRuntimeStore({
    getProfileStorageDirectory: () => join(directory, 'profiles', 'profile'),
    getFolderWorkspaces: () => [folder],
    getBots: () => [],
    getProjectGroups: () => [
      {
        id: 'group',
        name: 'Group',
        parentPath: tmpdir(),
        parentGroupId: null,
        createdFrom: 'manual',
        tabOrder: 1,
        isCollapsed: false,
        color: null,
        createdAt: 1,
        updatedAt: 1
      }
    ],
    getFolderWorkspace: () => folder,
    getRepos: () => [repo],
    getProjects: () => [project],
    getProjectHostSetups: () =>
      kind === 'ambiguous' ? [...setups, { ...setups[0], id: 'other' }] : [...setups]
  })
  const decision = Promise.withResolvers<boolean>()
  const shown = Promise.withResolvers<void>()
  const sampled = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const owner: DesktopOwner = {
    store,
    identity: () => (state.blocked ? null : state),
    verifyProfile: async () => state.profileCurrent,
    projectOwner: (id) => (id === project.id && state.evidence ? state.evidence : null),
    botsGroup: () => false,
    watch(check) {
      writes.add(check)
      return () => {
        writes.delete(check)
      }
    },
    async approve(detail) {
      state.prompts++
      expect(detail).toContain(directory)
      expect(detail).toContain(sessionId)
      expect(detail).toContain('Test project')
      shown.resolve()
      return state.held ? decision.promise : state.approved
    }
  }
  const snapshot = {
    bot: null,
    host: {
      folder: directory,
      workspace: { key: record.location.workspaceId },
      agent: record.provider,
      digests: {},
      epoch: 0
    }
  }
  const context: ObsidianSessionContext = {
    store: {
      hostId: 'local',
      readOnly: false,
      isSessionUnreadable: () => false,
      isSessionExplicitlyClosed: () => false,
      requireWritableRecord: () => record,
      onRecordsChanged(callback) {
        const check = () => callback([sessionId], true)
        listeners.add(check)
        return () => {
          listeners.delete(check)
        }
      }
    },
    deps: {
      hostId: 'local',
      stateDirectory: directory,
      isBotHome: () => kind === 'bot',
      sessionMembershipCurrent: () => true,
      readOnlySession: () => null,
      resolveSessionToolServers: async (_record, _cwd, _relays, token, current) => {
        rememberDesktopSnapshot(
          current,
          kind === 'wrong' ? 'different' : token,
          kind === 'missing' ? null : snapshot,
          () => snapshot
        )
        return SessionMcpTools.none
      },
      launchTools: {
        changed: async () => false,
        outdated: () => false,
        verifyHostServers: async () => false,
        hostChanges: async () => {
          if (state.pause && --state.pause === 0) {
            sampled.resolve()
            await release.promise
          }
          return new Map()
        }
      }
    }
  }
  const tools = await sessionToolSources(context).resolveToolServers?.(
    record,
    directory,
    false,
    'spawn-owner'
  )
  if (!tools) {
    throw new Error('missing offer')
  }
  const deliver = () =>
    deliverHostMcpServers(sessionId, 'Claude Code', tools, async () => [], kind === 'managed')
  if (kind === 'wrong-session') {
    await deliverHostMcpServers(randomUUID(), 'Claude Code', tools, async () => [])
  }
  if (kind === 'managed-retry') {
    await deliverHostMcpServers(sessionId, 'Claude Code', tools, async () => [], true)
  }
  if (kind !== 'undelivered') {
    await deliver()
  }
  const open = async () => {
    const launch = desktopLaunchFor(sessionHostMcpDelivered(sessionId))
    return launch ? openLocalNotes(launch, owner, cancel.signal).catch(() => null) : null
  }
  const change = () => writes.forEach((check) => check())
  const attempt = randomUUID()
  const connect = async () => {
    const reader = await open()
    if (!reader) {
      throw new Error('missing reader')
    }
    const { grant } = reader.ready
    return {
      reader,
      search: (query = 'evidence') => reader.request({ action: 'search', attempt, grant, query }),
      read: (name = 'Original.md') =>
        reader.request({ action: 'read', attempt, grant, name, line: 2 })
    }
  }
  return {
    open,
    connect,
    sessionId,
    directory,
    state,
    listeners,
    writes,
    record,
    change,
    folder,
    project,
    shown,
    decision,
    sampled,
    release,
    cancel
  }
}

test('a confirmed local project returns bounded original evidence only to its live desktop grant', async () => {
  const a = await setup()
  expect(a.state.prompts).toBe(0)
  const { reader, search, read } = await a.connect()
  expect(a.state.prompts).toBe(1)
  const hit = await search()
  expect(hit).toMatchObject({
    kind: 'search',
    searched: 1,
    hits: [{ path: 'Original.md', line: 2 }]
  })
  if (hit?.kind !== 'search') {
    throw new Error('missing hit')
  }
  const { source, route, path, line, sha256 } = hit.hits[0]
  expect(await read()).toMatchObject({
    kind: 'read',
    excerpt: 'Synthetic evidence',
    citation: { source, route, path, line, sha256, observedAt: expect.any(String) }
  })
  expect(
    await reader.request({
      action: 'read',
      attempt: randomUUID(),
      grant: randomUUID(),
      name: 'Original.md',
      line: 1
    })
  ).toBeNull()
  expect(await read('../Original.md')).toBeNull()
  expect(reader.signal.aborted).toBe(true)
  expect(a.listeners.size + a.writes.size).toBe(0)
})

test.each([
  'wrong',
  'missing',
  'managed',
  'managed-retry',
  'ambiguous',
  'member-missing',
  'unbound',
  'directory',
  'wrong-session',
  'undelivered',
  'remote',
  'profile',
  'bot',
  'project',
  'unassigned',
  'no-evidence',
  'released',
  'declined'
])('denied %s cannot list or read', async (kind) => {
  const a = await setup(kind)
  if (kind === 'remote') {
    a.folder.connectionId = 'remote'
  }
  if (kind === 'profile') {
    a.state.profileId = 'new'
  }
  if (kind === 'project') {
    a.folder.projectId = 'wrong'
  }
  if (kind === 'unassigned') {
    delete a.folder.projectId
  }
  if (kind === 'no-evidence') {
    a.state.evidence = ''
  }
  if (kind === 'unbound') {
    delete a.folder.localProjectBinding
  }
  if (kind === 'member-missing') {
    a.project.sourceRepoIds = []
  }
  if (kind === 'directory') {
    a.record.launchDirectory = join(a.directory, 'other')
  }
  if (kind === 'released') {
    a.record.lease.claimStatus = 'released'
  }
  if (kind === 'declined') {
    a.state.approved = false
  }
  expect(await a.open()).toBeNull()
  expect(a.state.prompts).toBe(kind === 'declined' ? 1 : 0)
  expect(a.listeners.size + a.writes.size).toBe(0)
})

test('no selection paths or writes cross the desktop contract', () => {
  const attempt = randomUUID()
  expect(
    notesCommand.safeParse({
      action: 'open',
      attempt,
      sessionId: 's',
      agent: 'claude',
      workspaceId: 'folder:w',
      directory: tmpdir()
    }).success
  ).toBe(false)
  expect(
    notesCommand.safeParse({ action: 'create', attempt, grant: randomUUID(), name: 'Original.md' })
      .success
  ).toBe(false)
})

test.each(['tab', 'owner'])(
  'a late affirmative answer cannot authorize a different %s',
  async (kind) => {
    const a = await setup()
    a.state.held = true
    const pending = a.open()
    await a.shown.promise
    if (kind === 'tab') {
      a.state.tabId = 'new'
    } else {
      a.state.evidence = 'other'
    }
    a.change()
    expect(await pending).toBeNull()
    a.decision.resolve(true)
    expect(a.writes.size + a.listeners.size).toBe(0)
  }
)

test.each([
  'project',
  'unassigned',
  'no-evidence',
  'profile',
  'profile-replaced',
  'silent-profile',
  'member',
  'rebound',
  'withdrawn',
  'reissued',
  'silent-owner',
  'replacement',
  'cancel',
  'launch',
  'epoch',
  'silent'
])('a held read cannot cross %s', async (kind) => {
  const a = await setup()
  const peer = await setup()
  const active = await a.connect()
  const other = await peer.connect()
  a.state.pause = 2
  const pending = active.read()
  await a.sampled.promise
  try {
    if (kind === 'project') {
      a.folder.projectId = 'other'
    }
    if (kind === 'unassigned') {
      delete a.folder.projectId
    }
    if (kind === 'no-evidence' || kind === 'reissued') {
      a.state.evidence = kind === 'reissued' ? 'different-proof' : ''
    }
    if (kind === 'profile') {
      a.state.profileId = 'other'
    }
    if (kind === 'rebound') {
      a.folder.localProjectBinding = folderBinding(a.folder, 'changed')
    }
    if (kind === 'member') {
      a.project.sourceRepoIds = []
    }
    if (kind === 'profile-replaced') {
      a.state.profileCreatedAt++
    }
    if (kind === 'withdrawn') {
      a.state.blocked = true
    }
    if (kind === 'replacement') {
      await deliverHostMcpServers(a.sessionId, 'Claude Code', SessionMcpTools.none, async () => [])
    }
    if (kind === 'cancel') {
      a.cancel.abort()
    }
    if (kind === 'launch') {
      a.record.lease.runtimeFence++
    }
    if (kind === 'epoch') {
      advanceBotToolsEpoch(a.directory)
    }
    if (kind === 'silent') {
      a.folder.isArchived = true
    }
    if (kind === 'silent-owner') {
      a.state.evidence = ''
    }
    if (kind === 'silent-profile') {
      a.state.profileCurrent = false
    }
    if (kind === 'silent' || kind === 'silent-owner' || kind === 'silent-profile') {
      a.release.resolve()
    } else {
      a.change()
      expect(active.reader.signal.aborted).toBe(true)
    }
    expect(await pending).toBeNull()
    expect(a.listeners.size + a.writes.size).toBe(0)
  } finally {
    a.release.resolve()
  }
  expect(await other.read()).toMatchObject({ excerpt: 'Synthetic evidence' })
  expect(peer.state.prompts).toBe(1)
})
