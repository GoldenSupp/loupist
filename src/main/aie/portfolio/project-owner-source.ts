import type { OrcaAccountService } from '../../orca-profiles/orca-account-service'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

export type ProjectOwnerSource = {
  store: Store
  account: OrcaAccountService
  currentConnection: (id: string) => boolean
}

type FolderRuntime = Pick<OrcaRuntimeService, 'createFolderWorkspace'>
const sources = new WeakMap<FolderRuntime, ProjectOwnerSource>()

export function registerProjectOwnerSource(
  runtime: OrcaRuntimeService,
  source: ProjectOwnerSource
) {
  sources.set(runtime, source)
  source.account.onSignOutStarted(() => {
    if (sources.get(runtime) === source) {
      sources.delete(runtime)
    }
  })
}

export function projectOwnerSource(runtime: FolderRuntime) {
  return sources.get(runtime)
}
