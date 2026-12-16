// A vault resume on a stopped local WSL host starts it first (a person's act). Its caller toasts a
// failed launch, so a failed start must not toast too: the person sees one toast, naming the start.
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'

const { connect, create, toastError } = vi.hoisted(() => ({
  connect: vi.fn(),
  create: vi.fn(),
  toastError: vi.fn()
}))
vi.mock('@/components/status-bar/host-connections/runtime-environment-explicit-connect', () => ({
  // Like the real one: a failure message given means it toasts that message itself.
  connectRuntimeHostAndReloadProjects: async (environmentId: string, failure: string | null) => {
    connect(environmentId, failure)
    if (failure) {
      toastError(failure)
    }
    return false
  }
}))
vi.mock('@/runtime/hosted-terminals/creation/web-runtime-terminal-create-operation', () => ({
  createWebRuntimeSessionTerminalResult: create
}))
vi.mock('@/runtime/hosted-terminals/creation/web-runtime-terminal-create-failure-notice', () => ({
  notifyWebRuntimeTerminalCreateFailure: toastError
}))
vi.mock('@/lib/workspace/ownership/worktree-runtime-owner', () => ({
  getKnownExecutionHostIdForWorktree: () => null,
  runtimeEnvironmentIdOrLocalUnlessTwin: () => 'wsl-1'
}))
vi.mock('@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment', () => ({
  isWebRuntimeSessionActive: () => true
}))
vi.mock('sonner', () => ({ toast: { error: toastError } }))

const { launchAiVaultSessionInNewTab } = await import('./launch-ai-vault-session')

afterEach(() => {
  connect.mockReset()
  create.mockReset()
  toastError.mockReset()
})

it('reports a failed start to the caller without launching elsewhere or notifying twice', async () => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    wslHostStatuses: {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the stopped selector reads only state and distro
      'wsl-1': { state: 'distro-stopped', distro: 'Orca-Ubuntu' } as never
    }
  })

  const result = launchAiVaultSessionInNewTab({
    agent: 'claude',
    worktreeId: 'repo::/w',
    command: 'claude --resume s1'
  })
  if (result.tabId !== null) {
    throw new Error('expected a runtime launch')
  }
  await expect(result.runtimeLaunch).resolves.toEqual({
    status: 'failed',
    message: expect.stringContaining('Orca-Ubuntu')
  })
  // The start was asked for, quietly: the vault caller's toast is the only one.
  expect(connect).toHaveBeenCalledExactlyOnceWith('wsl-1', null)
  expect(toastError).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
})
