import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicKnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  showWslRuntimeRetiredNotice,
  wslRuntimeRetiredNoticeHost
} from './wsl-runtime-retired-notice'

const toastInfo = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { info: toastInfo } }))

const repo = { path: 'C:\\code\\app', displayName: 'app' }
type Environment = Pick<PublicKnownRuntimeEnvironment, 'id' | 'orcadDeployment'>
const ubuntuHost: Environment = {
  id: 'env-ubuntu',
  orcadDeployment: { kind: 'wsl', distro: 'Ubuntu', localPort: 1, remotePort: 2 }
}

function deps() {
  return {
    servesWindowsDriveFolders: vi.fn(() => null),
    addRepoPath: vi.fn(async () => null),
    onUpdateRequired: vi.fn()
  }
}

beforeEach(() => toastInfo.mockReset())

describe('the WSL host behind a retired WSL default', () => {
  it("is the default distro's host, only while hosts take new work", () => {
    expect(wslRuntimeRetiredNoticeHost([ubuntuHost], 'ubuntu', true)).toEqual({
      id: 'env-ubuntu',
      distro: 'Ubuntu'
    })
    // Main refuses adds while hosts are off or blocked, so none is offered.
    expect(wslRuntimeRetiredNoticeHost([ubuntuHost], 'Ubuntu', false)).toBeNull()
    expect(wslRuntimeRetiredNoticeHost([ubuntuHost], 'Debian', true)).toBeNull()
    // A WSL default with no distro names no host.
    expect(wslRuntimeRetiredNoticeHost([ubuntuHost], null, true)).toBeNull()
  })
})

describe('the notice after a drive add under a WSL default', () => {
  it('only adds the drive folder on the selected host after consent', () => {
    const injected = deps()
    showWslRuntimeRetiredNotice({
      repo,
      host: { id: 'env-ubuntu', distro: 'Ubuntu' },
      deps: injected
    })
    const [, options] = toastInfo.mock.calls[0]
    expect(injected.addRepoPath).not.toHaveBeenCalled()
    options.action.onClick()
    expect(injected.addRepoPath).toHaveBeenCalledExactlyOnceWith('/mnt/c/code/app', 'folder', {
      runtimeEnvironmentId: 'env-ubuntu',
      allowWindowsDrive: true,
      displayName: 'app'
    })
  })

  it('offers no add without a target host', () => {
    showWslRuntimeRetiredNotice({ repo, host: null, deps: deps() })
    const [, options] = toastInfo.mock.calls[0]
    expect(options.action).toBeUndefined()
  })
})
