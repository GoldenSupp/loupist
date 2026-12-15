import { z } from 'zod'
import { PI_THINKING_LEVELS } from '../../../shared/agent-session/options/reconciliation/structured-agent-session-effective-effort'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type {
  JsonlRpcAgentConnection,
  JsonlRpcAgentConnectionOptions
} from '../../jsonl-rpc/agent-connection'
import { piModelOptionId, readPiRpcModelOptions } from '../../pi/rpc/options/rpc-model-options'
import { piRpcModelSchema } from '../../pi/rpc/options/rpc-model-schema'
import { piRpcMessageSchema } from '../../pi/rpc/rpc-protocol'
import { requireThat } from '../contract'
import type { Execution } from './processor'

type Connection = Pick<JsonlRpcAgentConnection, 'request' | 'close'>
const idle = lazyZodSchema(() =>
  z.object({
    model: piRpcModelSchema,
    thinkingLevel: z.string().optional(),
    sessionId: z.string().min(1),
    sessionFile: z.null().optional(),
    isStreaming: z.literal(false),
    isCompacting: z.literal(false),
    pendingMessageCount: z.literal(0),
    messageCount: z.int().nonnegative(),
    autoCompactionEnabled: z.literal(false)
  })
)

export async function piTurn(
  input: Execution,
  connect: (events: JsonlRpcAgentConnectionOptions) => Connection
) {
  const { signal, route, prompt } = input
  if (route.effort !== undefined) {
    requireThat(PI_THINKING_LEVELS.includes(route.effort), 'unavailable')
  }
  signal.throwIfAborted()
  const completed = Promise.withResolvers<void>()
  let failed = false
  let sent = false
  let settled = false
  let configuringThinking = false
  let closing: ReturnType<Connection['close']> | undefined
  function reject() {
    failed = true
    completed.resolve()
  }
  const rpc = connect({
    onClose: reject,
    onExit: reject,
    onOversizedEvent: reject,
    onDiagnostic: reject,
    onRecord: ({ type }) => {
      if (type === 'thinking_level_changed' && configuringThinking && !sent) {
        return
      }
      if (type === 'agent_settled' && sent && !settled) {
        settled = true
        completed.resolve()
      } else if (
        !sent ||
        settled ||
        ![
          'agent_start',
          'turn_start',
          'message_start',
          'message_update',
          'message_end',
          'turn_end',
          'agent_end'
        ].includes(type)
      ) {
        reject()
      }
    }
  })
  function close() {
    return (closing ??= rpc.close())
  }
  function stop() {
    reject()
    if (sent && !settled) {
      void rpc.request('abort').catch(() => {})
    }
    void close().catch(() => {})
  }
  signal.addEventListener('abort', stop, { once: true })
  function check() {
    signal.throwIfAborted()
    requireThat(!failed, 'unverified')
  }
  async function state() {
    const value = idle.parse(await rpc.request('get_state'))
    check()
    requireThat(
      value.model.provider === route.provider &&
        value.model.id === route.model &&
        (route.effort === undefined || value.thinkingLevel === route.effort),
      'mismatch'
    )
    return value
  }
  try {
    check()
    await rpc.request('set_auto_retry', { enabled: false })
    await rpc.request('set_auto_compaction', { enabled: false })
    const models = await readPiRpcModelOptions(rpc)
    const id = piModelOptionId(route.provider, route.model)
    const matching = models.filter((row) => row.id === id)
    requireThat(matching.length === 1, 'unavailable')
    if (route.effort !== undefined) {
      requireThat(
        matching[0].efforts.some((option) => option.value === route.effort),
        'unavailable'
      )
      configuringThinking = true
      try {
        await rpc.request('set_thinking_level', { level: route.effort })
      } finally {
        configuringThinking = false
      }
      check()
    }
    const initial = await state()
    requireThat(initial.messageCount === 0, 'unverified')
    await input.beforeSend()
    check()
    sent = true
    const answer = await rpc.request('prompt', { message: prompt })
    z.object({ disposition: z.literal('started') }).parse(answer)
    await completed.promise
    check()
    const final = await state()
    requireThat(final.sessionId === initial.sessionId && settled, 'mismatch')
    const { messages } = z
      .object({ messages: z.array(piRpcMessageSchema).max(3) })
      .parse(await rpc.request('get_messages'))
    check()
    requireThat(messages.length === final.messageCount, 'mismatch')
    if (messages[0]?.role === 'system') {
      const system = messages.shift()
      requireThat(
        !system?.toolsAdded || (Array.isArray(system.toolsAdded) && !system.toolsAdded.length),
        'unverified'
      )
    }
    const [user, assistant] = messages
    requireThat(
      messages.length === 2 &&
        user?.role === 'user' &&
        assistant?.role === 'assistant' &&
        assistant.model === route.model &&
        assistant.provider === route.provider &&
        assistant.stopReason === 'stop' &&
        !assistant.errorMessage,
      'unverified'
    )
    const content = user.content
    requireThat(
      typeof content === 'string'
        ? content === prompt
        : content.length === 1 && content[0].type === 'text' && content[0].text === prompt,
      'mismatch'
    )
    const blocks = assistant.content
    if (typeof blocks === 'string') {
      return blocks
    }
    requireThat(
      blocks.every((block) => block.type === 'thinking' || block.type === 'text'),
      'invalid'
    )
    const text = blocks.filter((block) => block.type === 'text')
    requireThat(text.length === 1 && text[0].text, 'invalid')
    return text[0].text
  } finally {
    signal.removeEventListener('abort', stop)
    const verdict = await close()
    requireThat(
      verdict.root === 'exited' && (!verdict.tree || verdict.tree === 'exited'),
      'unverified'
    )
  }
}
