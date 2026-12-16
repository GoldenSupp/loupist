import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { workspaceCreatedSchema } from '../../../shared/telemetry/schemas/telemetry-app-event-schemas'
import { multiRepoProjectChangedSchema } from '../../../shared/telemetry/schemas/telemetry-repository-event-schemas'
import type { TaskFolderMemberCheckout } from '../../../shared/project/task-folder/task-folder-types'
import type { Store } from '../../persistence/loading-store/store'
import { validate } from '../../telemetry/validator'

vi.mock('posthog-node', () => {
  throw new Error('Telemetry must not load the SDK')
})

vi.mock('electron', () => ({ app: { isPackaged: false } }))

vi.mock('../../git/worktrees/creation/create-event-repo-probe', () => ({
  probeCreateEventRepoFacts: vi.fn(async () => undefined)
}))

function makeStore(optedIn: boolean): Store {
  const settings: GlobalSettings = {
    ...getDefaultSettings('/home'),
    telemetry: {
      optedIn,
      installId: '11111111-1111-4111-8111-111111111111',
      existedBeforeTelemetryRelease: false
    }
  }
  const stub = {
    getSettings: () => settings,
    updateSettings: vi.fn(),
    getRepos: () => [{ id: 'repo-1' }, { id: 'repo-2' }]
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements only the Store methods read by initTelemetry, track, and cohort-classifier.
  return stub as unknown as Store
}

function makeMembers(count: number): TaskFolderMemberCheckout[] {
  return Array.from({ length: count }, (_, idx) => ({
    memberId: `member-${idx}`,
    displayName: `repo-${idx}`,
    kind: idx === 0 ? 'folder' : 'git',
    sourcePath: `/tmp/repo-${idx}`,
    checkoutPath: `/tmp/wt/repo-${idx}`,
    relativePath: `repo-${idx}`
  }))
}

describe('workspace_created and multi_repo_project_changed schemas', () => {
  it('accepts Task Folder buckets and rejects unknown keys or raw counts', () => {
    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        task_folder_root: 'folder',
        task_folder_member_count_bucket: '2-3'
      }).success
    ).toBe(true)

    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        task_folder_root: 'git',
        task_folder_member_count_bucket: 3
      }).success
    ).toBe(false)

    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        path: '/Users/example/repo'
      }).success
    ).toBe(false)

    expect(
      validate('multi_repo_project_changed', {
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false
      }).ok
    ).toBe(true)

    expect(
      multiRepoProjectChangedSchema.safeParse({
        action: 'group_upgraded',
        member_count_bucket: 3,
        added_count_bucket: '2-3',
        was_multi_repo: false
      }).success
    ).toBe(false)

    expect(
      multiRepoProjectChangedSchema.safeParse({
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false,
        repoName: 'secret-repo'
      }).success
    ).toBe(false)
  })
})

describe('workspace creation with telemetry disabled', () => {
  const prepared: { event: string; properties: Record<string, unknown>; admitted: boolean }[] = []

  beforeEach(() => {
    vi.resetModules()
    prepared.length = 0
  })

  afterEach(async () => {
    const client = await import('../../telemetry/client')
    await client.shutdownTelemetry()
    vi.restoreAllMocks()
    vi.resetModules()
    expect(prepared.filter((entry) => entry.admitted)).toEqual([])
  })

  async function initClient(store: Store) {
    const client = await import('../../telemetry/client')
    client.initTelemetry(store, () => {
      throw new Error('Telemetry must not schedule a transport')
    })
    expect(client.isTelemetryEnabled()).toBe(false)
    // Inspect what the producer prepared while keeping the real admission decision.
    const track = client.track
    vi.spyOn(client, 'track').mockImplementation((event, properties) => {
      const admitted = track(event, properties)
      prepared.push({ event, properties: { ...properties }, admitted })
      return admitted
    })
    return client
  }

  it('buckets Task Folder properties for git and plain-folder creates and omits them for normal creates', async () => {
    await initClient(makeStore(true))
    const { beginWorkspaceCreateTelemetry, trackRuntimeWorkspaceCreate } =
      await import('./workspace-create-telemetry')

    const gitTaskFolder = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/secret-git-root',
      fromExistingBranch: false,
      isFolder: false
    })
    gitTaskFolder.succeeded(undefined, { taskFolderMembers: makeMembers(4) })

    const folderTaskFolder = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/secret-folder-root',
      fromExistingBranch: false,
      isFolder: true
    })
    folderTaskFolder.succeeded(undefined, { taskFolderMembers: makeMembers(2) })

    const normalGit = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/secret-normal-git',
      fromExistingBranch: true,
      isFolder: false
    })
    normalGit.succeeded(undefined, { taskFolderMembers: undefined })

    await trackRuntimeWorkspaceCreate({}, async (events) => {
      events.begin('/tmp/secret-runtime-folder', { isFolder: true })
      return { worktree: { taskFolderMembers: makeMembers(3) } }
    })

    const created = prepared.filter((m) => m.event === 'workspace_created')
    expect(created).toHaveLength(4)
    const serialized = JSON.stringify(created)
    expect(serialized).not.toContain('secret-')

    const byRoot = created.map((m) => ({
      source: m.properties.source,
      task_folder_root: m.properties.task_folder_root,
      task_folder_member_count_bucket: m.properties.task_folder_member_count_bucket
    }))
    expect(byRoot).toEqual(
      expect.arrayContaining([
        {
          source: 'sidebar',
          task_folder_root: 'git',
          task_folder_member_count_bucket: '4-7'
        },
        {
          source: 'sidebar',
          task_folder_root: 'folder',
          task_folder_member_count_bucket: '2-3'
        },
        {
          source: 'sidebar',
          task_folder_root: undefined,
          task_folder_member_count_bucket: undefined
        },
        {
          source: 'unknown',
          task_folder_root: 'folder',
          task_folder_member_count_bucket: '2-3'
        }
      ])
    )
  })

  it('buckets multi-repo changes and ignores removals and single-member creates', async () => {
    await initClient(makeStore(true))
    const { projectMemberCount, trackMultiRepoProjectChanged } =
      await import('../../telemetry/multi-repo-project-telemetry')

    expect(projectMemberCount(undefined)).toBe(0)
    expect(projectMemberCount({ sourceRepoIds: ['r1'] })).toBe(1)
    expect(projectMemberCount({ sourceRepoIds: [], members: [] })).toBe(0)
    expect(
      projectMemberCount({
        sourceRepoIds: ['r1'],
        members: [
          { id: 'm1', displayName: 'a', kind: 'git' },
          { id: 'm2', displayName: 'b', kind: 'git' }
        ]
      })
    ).toBe(2)

    // No-op: edit, removal, and single-member create emit nothing.
    trackMultiRepoProjectChanged('members_added', 2, 2)
    trackMultiRepoProjectChanged('members_added', 3, 2)
    trackMultiRepoProjectChanged('members_added', 0, 1)

    // Single-repo -> multi-repo via Settings, then adding another member, plus group upgrades.
    trackMultiRepoProjectChanged('members_added', 1, 2)
    trackMultiRepoProjectChanged('members_added', 2, 4)
    trackMultiRepoProjectChanged('group_upgraded', 0, 3)
    trackMultiRepoProjectChanged('group_upgraded', 3, 3)

    const events = prepared.filter((m) => m.event === 'multi_repo_project_changed')
    expect(events.map((m) => m.properties)).toEqual([
      expect.objectContaining({
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false
      }),
      expect.objectContaining({
        action: 'members_added',
        member_count_bucket: '4-7',
        added_count_bucket: '2-3',
        was_multi_repo: true
      }),
      expect.objectContaining({
        action: 'group_upgraded',
        member_count_bucket: '2-3',
        added_count_bucket: '2-3',
        was_multi_repo: false
      }),
      expect.objectContaining({
        action: 'group_upgraded',
        member_count_bucket: '2-3',
        added_count_bucket: '0',
        was_multi_repo: true
      })
    ])
  })

  it('respects telemetry opt-out and emits nothing for workspace_created or multi_repo_project_changed', async () => {
    const client = await initClient(makeStore(false))
    expect(client.telemetrySettings()?.optedIn).toBe(false)
    const { beginWorkspaceCreateTelemetry } = await import('./workspace-create-telemetry')
    const { trackMultiRepoProjectChanged } =
      await import('../../telemetry/multi-repo-project-telemetry')

    const folderTaskFolder = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/opted-out-folder',
      fromExistingBranch: false,
      isFolder: true
    })
    folderTaskFolder.succeeded(undefined, { taskFolderMembers: makeMembers(2) })
    trackMultiRepoProjectChanged('members_added', 1, 2)

    expect(prepared.map(({ event, admitted }) => [event, admitted])).toEqual([
      ['workspace_created', false],
      ['multi_repo_project_changed', false]
    ])
  })
})
