// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { registerWindowsPathAccessEnvironments } from '@/lib/files/os-open/windows-path-access'
import type * as RangeClient from '@/runtime/files/reads/runtime-file-range-client'

const statRemoteRuntimeFile = vi.hoisted(() => vi.fn())

vi.mock('@/runtime/files/reads/runtime-file-range-client', async (importOriginal) => ({
  ...(await importOriginal<typeof RangeClient>()),
  statRemoteRuntimeFile
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }))

import { BinaryFileDefaultAppButton } from './BinaryFileDefaultAppButton'
import { useAppStore } from '@/store'

const openFilePath = vi.fn(async () => true)
const originalApi = window.api
const originalAgent = navigator.userAgent
const WSL_HOST = {
  id: 'wsl-ubuntu',
  orcadDeployment: { kind: 'wsl' as const, distro: 'Ubuntu', localPort: 7000, remotePort: 7001 }
}
const source = {
  target: { kind: 'environment' as const, environmentId: 'wsl-ubuntu' },
  filePath: '/home/me/repo/report.pdf',
  relativePath: 'report.pdf',
  worktreeId: 'wt-1'
}

function setUserAgent(value: string): void {
  Object.defineProperty(navigator, 'userAgent', { value, configurable: true })
}

beforeEach(() => {
  openFilePath.mockClear()
  statRemoteRuntimeFile.mockReset()
  setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Loupist')
  registerWindowsPathAccessEnvironments(() => [WSL_HOST])
  Object.defineProperty(window, 'api', {
    value: { ...originalApi, shell: { ...originalApi?.shell, openFilePath } },
    configurable: true,
    writable: true
  })
})

afterEach(() => {
  cleanup()
  useAppStore.setState({ wslHostStatuses: {} })
  setUserAgent(originalAgent)
  registerWindowsPathAccessEnvironments(() => [])
  Object.defineProperty(window, 'api', { value: originalApi, configurable: true, writable: true })
})

it('keeps a WSL share untouched until the host can verify the file (E9)', async () => {
  const stopped = {
    environmentId: WSL_HOST.id,
    distro: 'Ubuntu',
    state: 'distro-stopped' as const,
    detail: null
  }
  useAppStore.setState({ wslHostStatuses: { [WSL_HOST.id]: stopped } })
  statRemoteRuntimeFile
    .mockRejectedValueOnce(new Error('Runtime environment is not connected'))
    .mockResolvedValueOnce({ size: 1, isDirectory: false, mtime: 1 })
  render(<BinaryFileDefaultAppButton source={source} />)
  const open = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
  }

  await open()
  expect(statRemoteRuntimeFile).not.toHaveBeenCalled()
  expect(openFilePath).not.toHaveBeenCalled()

  useAppStore.setState({ wslHostStatuses: {} })
  await open()
  expect(openFilePath).not.toHaveBeenCalled()

  await open()
  expect(openFilePath).toHaveBeenCalledWith('/home/me/repo/report.pdf', 'runtime:wsl-ubuntu')
})
