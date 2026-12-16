// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const state: {
    model: unknown
    capability: 'supported' | 'unsupported' | 'unknown'
    hostEntry: unknown
    callRuntimeRpc: ReturnType<typeof vi.fn>
  } = {
    model: null,
    capability: 'supported',
    hostEntry: undefined,
    callRuntimeRpc: vi.fn()
  }
  return state
})

vi.mock('./use-panel-model', () => ({
  useSourceControlPanelModel: () => mocks.model
}))
vi.mock('./panel-ready', () => ({ SourceControlPanelReady: () => null }))
vi.mock('./TaskFolderPrStatusBadge', () => ({
  TaskFolderPrStatusBadge: () => null
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: mocks.callRuntimeRpc
}))
vi.mock('@/runtime/rpc/compatibility/runtime-capability-proof', () => ({
  runtimeEnvironmentSupportsCapability: () => new Promise(() => {})
}))
vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability', () => ({
  useStructuredAgentSessionHostCapabilityState: (target: unknown) =>
    target ? mocks.capability : 'unknown'
}))
vi.mock('@/runtime/hosts/display/execution-host-display-label', () => ({
  selectExecutionHostDisplayLabel: () => 'Ubuntu-22.04'
}))
vi.mock('@/store/slices/runtime-status/views/use-runtime-status-view', () => ({
  useRuntimeHostStatusViewSelector: (_id: unknown, select: (entry: unknown) => unknown) =>
    select(mocks.hostEntry)
}))
vi.mock('../../../wsl-host-stopped/use-stopped-wsl-host', () => ({
  useWslHostReadOutage: () => null
}))
vi.mock('@/store', async () => ({
  useAppStore: (await import('zustand')).create(() => ({}))
}))

import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { useTaskFolderStatus } from './use-task-folder-status'
import { useTaskFolderSourceControlRoute } from './use-task-folder-source-control-route'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SourceControlPanel } from './panel'

function renderPanel(): void {
  render(
    <TooltipProvider>
      <SourceControlPanel />
    </TooltipProvider>
  )
}

const SNAPSHOT = {
  workspaceRoot: '/home/dev/orca/workspaces/test-work',
  repositories: [
    {
      rootPath: '/home/dev/orca/workspaces/test-work/api',
      relativePath: 'api',
      displayName: 'api',
      branch: 'test-work',
      upstream: null,
      ahead: 0,
      behind: 0,
      statusToken: 'reviewed',
      changes: []
    }
  ],
  totalChangedFiles: 0,
  scannedAt: 1
}

function folderTaskModel(hostId: string) {
  return {
    activeRepo: { id: 'anchor', kind: 'folder' },
    isFolder: true,
    worktreePath: '/home/dev/orca/workspaces/test-work',
    activeWorktree: {
      id: 'anchor::/home/dev/orca/workspaces/test-work',
      hostId,
      taskFolderRoot: '/home/dev/orca/workspaces/test-work',
      taskFolderMembers: [
        {
          memberId: 'api',
          displayName: 'api',
          kind: 'git' as const,
          sourcePath: '/home/dev/src/api',
          checkoutPath: '/home/dev/orca/workspaces/test-work/api',
          relativePath: 'api'
        }
      ]
    }
  }
}

describe('Task Folder Source Control on the workspace host', () => {
  beforeEach(() => {
    mocks.capability = 'supported'
    mocks.hostEntry = undefined
    mocks.callRuntimeRpc.mockResolvedValue(SNAPSHOT)
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('replaces the route when the same worktree ID moves between hosts', () => {
    const worktreeId = 'anchor::/home/dev/orca/workspaces/test-work'
    const options: { initialProps: ExecutionHostId } = { initialProps: 'local' }
    const { result, rerender } = renderHook(
      (hostId) => useTaskFolderSourceControlRoute({ hostId, worktreeId }),
      options
    )
    expect(result.current?.target).toEqual({ kind: 'local' })

    rerender('runtime:wsl-env')
    expect(result.current).toEqual({
      hostId: 'runtime:wsl-env',
      worktreeId,
      target: { kind: 'environment', environmentId: 'wsl-env' }
    })

    rerender('ssh:box')
    expect(result.current).toBeNull()
  })

  it('distinguishes a failed read from an outdated runtime without falling back to local discovery', async () => {
    mocks.capability = 'unknown'
    mocks.hostEntry = { status: { capabilities: [] }, checkedAt: 1 }
    mocks.callRuntimeRpc.mockRejectedValueOnce(new Error('runtime_unavailable'))
    mocks.callRuntimeRpc.mockRejectedValueOnce({ code: 'method_not_found' })
    const local = vi.fn().mockResolvedValue(SNAPSHOT)
    vi.stubGlobal('api', { projects: { getMultiRepoStatus: local } })
    const {
      id: worktreeId,
      taskFolderRoot,
      taskFolderMembers
    } = folderTaskModel('local').activeWorktree
    const options: { initialProps: ExecutionHostId } = { initialProps: 'runtime:wsl-env' }
    const { result, rerender } = renderHook((hostId) => {
      const route = useTaskFolderSourceControlRoute({ hostId, worktreeId })!
      return useTaskFolderStatus(route, taskFolderRoot, taskFolderMembers)
    }, options)

    await waitFor(() =>
      expect(result.current.failure).toEqual({
        kind: 'failed',
        reason: 'runtime_unavailable'
      })
    )
    expect(mocks.callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'environment', environmentId: 'wsl-env' },
      'git.taskFolderStatus',
      { worktree: 'id:anchor::/home/dev/orca/workspaces/test-work' },
      expect.anything()
    )
    act(() => result.current.loadStatus())
    await waitFor(() => expect(result.current.failure).toEqual({ kind: 'outdated-host' }))
    expect(local).not.toHaveBeenCalled()

    rerender('local')
    await waitFor(() => expect(result.current.failure).toBeNull())
    expect(local).toHaveBeenCalledWith({
      worktreeId,
      workspaceRoot: taskFolderRoot,
      explicitMembers: taskFolderMembers,
      discoverNested: false
    })
  })

  it('keeps the last repositories but blocks commit after a refresh fails', async () => {
    mocks.callRuntimeRpc.mockResolvedValueOnce({
      ...SNAPSHOT,
      repositories: [
        {
          ...SNAPSHOT.repositories[0],
          changes: [
            {
              path: 'a.txt',
              indexStatus: ' ',
              worktreeStatus: 'M',
              staged: false,
              unstaged: true,
              untracked: false
            }
          ]
        }
      ]
    })
    mocks.callRuntimeRpc.mockRejectedValueOnce(new Error('request timed out'))
    mocks.model = folderTaskModel('runtime:wsl-env')
    renderPanel()
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'Reviewed change' } })
    const commit = screen.getByRole('button', { name: /^Commit \(1\)$/ })
    await waitFor(() => expect(commit).toHaveProperty('disabled', false))

    fireEvent.click(screen.getByRole('button', { name: 'Refresh repositories' }))

    await waitFor(() => expect(input).toHaveProperty('disabled', true))
    expect(screen.getByRole('textbox')).toBe(input)
    expect(commit).toHaveProperty('disabled', true)
  })
})
