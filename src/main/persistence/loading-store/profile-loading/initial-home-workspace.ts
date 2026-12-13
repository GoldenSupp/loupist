import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInitialFolderWorkspaceState } from '../../../../shared/folder-workspaces/initial-folder-workspace-state'
import { getDefaultWorkspaceDir } from '../../../../shared/orca-profiles/constants'
import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import { createLocalProjectRecord } from '../../../workspaces/catalog/local-project-record'

export function createInitialHomeWorkspaceState(state: PersistedState): PersistedState {
  const baseDir = state.settings?.workspaceDir?.trim() || getDefaultWorkspaceDir(homedir())
  const researchDir = join(baseDir, 'my-research')
  try {
    mkdirSync(researchDir, { recursive: true, mode: 0o700 })
  } catch {
    // Non-fatal in read-only or test environments; folder path still registers cleanly.
  }
  const research = createLocalProjectRecord({
    path: researchDir,
    kind: 'folder',
    displayName: 'My Research'
  })
  return createInitialFolderWorkspaceState(state, research)
}
