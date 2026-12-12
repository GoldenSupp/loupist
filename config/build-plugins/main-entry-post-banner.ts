import { resolve } from 'node:path'
import type { Rollup } from 'vite'
import { DAEMON_USAGE } from '../../src/main/daemon/launch/daemon-command-arguments'
import { ORCAD_LOCAL_SERVE_SELECTION_ENTRY } from '../../src/shared/remote-runtime/serve-supervisor/orcad-local-serve-selection'
import { createAieDisabledEntry } from './aie-launch-refusal'
import { createBootstrapFatalExitBanner } from './bootstrap-fatal-exit-banner'
import {
  createInheritedOrcaIdentityDropBanner,
  HOST_ENTRY_FILE_NAMES
} from './inherited-orca-identity-banner'
import { createLayoutOwnerBanner } from './layout-owner-banner'
import { MAIN_BUILD_ENTRY_POINTS } from './main-build-entry-points'

// postBanner lands after minification and Rolldown shifts index.js.map past it, keeping crash traces on the right line.
export function createMainEntryPostBanner(
  chunk: Pick<Rollup.RenderedChunk, 'fileName' | 'moduleIds'>,
  startupDiagnosticsBanner: (chunkName: string) => string
): string {
  const identityDrop = HOST_ENTRY_FILE_NAMES.has(chunk.fileName)
    ? createInheritedOrcaIdentityDropBanner()
    : ''
  if (chunk.fileName !== 'index.js') {
    if (
      identityDrop ||
      chunk.fileName === 'backend-entry.js' ||
      chunk.fileName === `${ORCAD_LOCAL_SERVE_SELECTION_ENTRY}.js`
    ) {
      const usage = chunk.fileName === 'daemon-entry.js' ? DAEMON_USAGE : undefined
      return createAieDisabledEntry(usage) || identityDrop
    }
    return identityDrop
  }
  if (!chunk.moduleIds.some((id) => resolve(id) === MAIN_BUILD_ENTRY_POINTS.index)) {
    throw new Error('Main startup must stay in index.js so __dirname resolves app assets')
  }
  // Source guards run after Rollup’s require prelude, too late to handle missing bootstrap dependencies.
  return (
    identityDrop +
    createLayoutOwnerBanner() +
    createBootstrapFatalExitBanner() +
    startupDiagnosticsBanner(chunk.fileName)
  )
}
