import type { WorldProcessingRoute, WorldProcessingState } from '../../../shared/world-processing'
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

async function fallbackModelsState(
  current: () => boolean,
  signal: AbortSignal
): Promise<WorldProcessingState> {
  const { processingCapabilities } = await import('../../aie/processing/desktop')
  const capability = await processingCapabilities({
    check: () => requireThat(current() && !signal.aborted, 'denied')
  })
  return {
    preference: null,
    choices: capability.choices,
    revision: '',
    status: 'disabled',
    ...(capability.reason ? { reason: capability.reason } : {})
  }
}

export async function readDesktopModelsOrStatus(
  reader: ReturnType<typeof desktopReader>,
  current: () => boolean,
  signal: AbortSignal
): Promise<WorldProcessingState> {
  try {
    return await reader('world', async (context) => {
      const { worldProcessor } = await import('../../aie/processing/desktop')
      context.check()
      try {
        return await worldProcessor.state(context)
      } catch (error) {
        if (error instanceof Error && error.message === 'unavailable') {
          return fallbackModelsState(current, signal)
        }
        throw error
      }
    })
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'verified_knowledge_addon_unavailable' || error.message === 'unavailable')
    ) {
      return fallbackModelsState(current, signal)
    }
    throw error
  }
}
