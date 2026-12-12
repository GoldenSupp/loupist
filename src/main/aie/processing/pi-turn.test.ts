import { expect, it } from 'vitest'
import { piTurn } from './pi-turn'

it('withholds the prompt when Pi lists the selected model but resolves a different one', async () => {
  const model = { provider: 'openai', id: 'selected' }
  const result = piTurn(
    {
      route: { provider: 'openai', model: 'selected' },
      prompt: 'private selection',
      signal: new AbortController().signal,
      async beforeSend() {
        throw new Error('unexpected release')
      }
    },
    () => ({
      async request(command) {
        if (command === 'set_auto_retry' || command === 'set_auto_compaction') {
          return
        }
        if (command === 'get_available_models') {
          return { models: [model] }
        }
        if (command === 'get_state') {
          return {
            model: { provider: 'openai', id: 'other' },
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
})
