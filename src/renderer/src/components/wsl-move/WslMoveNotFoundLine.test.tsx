// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WslMoveNewDistroProject } from '../../../../shared/wsl-move/wsl-move-orchestrator-types'

const store = vi.hoisted(() => ({
  addRepoPath: vi.fn(),
  fetchWslMovedProjects: vi.fn(async () => {})
}))
vi.mock('@/store', () => ({ useAppStore: { getState: () => store } }))

import { hasOpenWslMoveNewDistroProjects, WslMoveNotFoundLine } from './WslMoveNotFoundLine'

const userAction = vi.fn(async () => null)
const project = (id: string, folder: 'missing' | 'present', kind: 'repo' | 'folder' = 'repo') =>
  ({ kind, id, name: id, path: `/home/dev/${id}`, folder }) satisfies WslMoveNewDistroProject

beforeEach(() => {
  vi.stubGlobal('api', { wslMove: { orchestratorUserAction: userAction } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('the line naming what a replaced distro’s host could not re-take', () => {
  it('only removes outstanding missing projects after confirmation', async () => {
    render(
      <WslMoveNotFoundLine
        distro="Ubuntu"
        environmentId="wsl:ubuntu"
        projects={[
          project('gone', 'missing'),
          { ...project('resolved-repo', 'missing'), removed: true }
        ]}
      />
    )
    const remove = screen.getByRole('button', { name: /^Remove from / })
    fireEvent.click(remove)
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('gone')
    expect(dialog.textContent).not.toContain('resolved-repo')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(userAction).not.toHaveBeenCalled()
    fireEvent.click(remove)
    const confirm = within(screen.getByRole('dialog')).getByRole('button', {
      name: /^Remove from /
    })
    await act(async () => fireEvent.click(confirm))
    expect(userAction).toHaveBeenCalledExactlyOnceWith({
      distro: 'Ubuntu',
      action: 'remove-not-found'
    })
  })

  it('adds present folders on the host and marks only the ones it added', async () => {
    store.addRepoPath.mockImplementation(async (path: string) =>
      path.endsWith('ok') ? { id: 'new' } : null
    )
    render(
      <WslMoveNotFoundLine
        distro="Ubuntu"
        environmentId="wsl:ubuntu"
        projects={[
          project('ok', 'present'),
          project('bad', 'present', 'folder'),
          project('missing', 'missing'),
          { ...project('already', 'present'), added: true }
        ]}
      />
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add on host' })))
    expect(store.addRepoPath).toHaveBeenCalledTimes(2)
    expect(store.addRepoPath).toHaveBeenCalledWith('/home/dev/ok', 'git', {
      runtimeEnvironmentId: 'wsl:ubuntu',
      displayName: 'ok'
    })
    expect(store.addRepoPath).toHaveBeenCalledWith('/home/dev/bad', 'folder', {
      runtimeEnvironmentId: 'wsl:ubuntu',
      displayName: 'bad'
    })
    expect(userAction).toHaveBeenCalledWith({
      distro: 'Ubuntu',
      action: 'added-on-host',
      projects: ['repo:ok']
    })
  })

  it('closes the recovery record only once every project has been resolved', () => {
    const unresolved = project('a', 'missing')
    const added = { ...project('b', 'present'), added: true as const }
    expect(
      hasOpenWslMoveNewDistroProjects({ newDistroProjects: { projects: [unresolved, added] } })
    ).toBe(true)
    expect(
      hasOpenWslMoveNewDistroProjects({
        newDistroProjects: { projects: [{ ...unresolved, removed: true }, added] }
      })
    ).toBe(false)
  })
})
