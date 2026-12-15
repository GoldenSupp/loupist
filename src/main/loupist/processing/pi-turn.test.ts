import { expect, it } from 'vitest'
import { piTurn } from './pi-turn'

it.each([
  ['other', 'high'],
  ['selected', 'low']
])(
  'withholds the passage when Pi resolves %s at %s instead of the approved model and effort',
  async (id, thinkingLevel) => {
    const model = { provider: 'openai', id: 'selected', reasoning: true }
    const result = piTurn(
      {
        route: { provider: 'openai', model: 'selected', effort: 'high' },
        prompt: 'private selection',
        signal: new AbortController().signal,
        async beforeSend() {
          throw new Error('unexpected release')
        }
      },
      () => ({
        async request(command) {
          if (
            command === 'set_thinking_level' ||
            command === 'set_auto_retry' ||
            command === 'set_auto_compaction'
          ) {
            return
          }
          if (command === 'get_available_models') {
            return { models: [model] }
          }
          if (command === 'get_state') {
            return {
              model: { provider: 'openai', id },
              thinkingLevel,
              sessionId: 'fresh',
              messageCount: 0,
              pendingMessageCount: 0,
              isStreaming: false,
              isCompacting: false,
              autoCompactionEnabled: false
            }
          }
          throw new Error('unexpected prompt')
        },
        async close() {
          return { root: 'exited', tree: 'exited' }
        }
      })
    )
    await expect(result).rejects.toThrow('mismatch')
  }
)
