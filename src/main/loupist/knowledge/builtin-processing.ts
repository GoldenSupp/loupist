import { authorized } from '../../aie/world/publisher'
import type {
  WorldStorageState,
  WorldProcessingRoute,
  WorldProcessingState
} from '../../../shared/world-processing'
import { requireThat } from '../../aie/contract'
import type { desktopReader } from '../workspace-access'

export function resolveProcessingChoice(
  choices: readonly WorldProcessingRoute[],
  agent: string | undefined,
  model: string | undefined
): WorldProcessingRoute | null {
  if (agent === 'off' && model === 'off') {
    return null
  }
  const choice = choices.find(
    (row) => row.agent === agent && (row.option === model || row.model === model)
  )
  requireThat(choice !== undefined, 'unknown_model')
  return choice
}

export async function worldStorageState(
  reader?: ReturnType<typeof desktopReader>
): Promise<WorldStorageState> {
  requireThat(reader, 'approval_required')
  try {
    return await reader('world', async (context) => {
      const { page } = await authorized(
        context,
        {
          scope: context.scope,
          purpose: 'graph',
          retrieval: { desktop: false, request: { mode: 'neighborhood', limit: 1 } }
        },
        context.signal
      )
      requireThat(page, 'unavailable')
      return page.entityCount || page.nodes.length || page.restrictedRefs.length
        ? ('ready' as const)
        : ('empty' as const)
    })
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'setup-required' ||
        error.message === 'missing-binary' ||
        error.message === 'disabled')
    ) {
      return error.message
    }
    return 'unavailable'
  }
}

export async function readDesktopModelsOrStatus(
  reader: ReturnType<typeof desktopReader>
): Promise<WorldProcessingState> {
  const world = await worldStorageState(reader)
  if (world !== 'ready' && world !== 'empty') {
    return { world, status: 'unavailable', revision: '', choices: [], preference: null }
  }
  return reader('world', async (context) => {
    const { worldProcessor } = await import('../../aie/processing/desktop')
    context.check()
    return { ...(await worldProcessor.state(context)), world }
  })
}
