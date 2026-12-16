import { bindAuthor } from './knowledge-author'
import type { DispatchKnowledge, ProfileKnowledgeOptions } from './knowledge-operations'
export function createProfileKnowledge<Context>(
  options: ProfileKnowledgeOptions<Context>,
  lifetime: AbortSignal,
  dispatch: DispatchKnowledge,
  workerSignal: () => AbortSignal | undefined
) {
  return {
    bind(context: Context, signal?: AbortSignal) {
      const active = signal ? AbortSignal.any([lifetime, signal]) : lifetime
      return {
        author: bindAuthor(
          options.profileId,
          () => options.current(context),
          active,
          dispatch,
          workerSignal
        )
      }
    }
  }
}
