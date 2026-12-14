import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadClaudeAgentSdk } from '../../claude/claude-agent-sdk-loader'
import { createClaudeCodeProcessSpawn } from '../../claude/child-process/claude-agent-sdk-process-spawn'
import { claudeReadOnlyOptions } from '../../claude/claude-structured-read-only-options'
import { requireThat } from '../../aie/contract'
import type { Execution } from '../../aie/processing/processor'

export async function executeClaude(
  command: string,
  env: Record<string, string>,
  input: Execution
) {
  const { route, signal, prompt } = input
  const { query } = await loadClaudeAgentSdk()
  const cwd = await mkdtemp(join(tmpdir(), 'world-'))
  const abortController = new AbortController()
  const cancel = () => abortController.abort()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const spawner = createClaudeCodeProcessSpawn(undefined, process.platform, {
      pathToClaudeCodeExecutable: command
    })
    await input.beforeSend()
    signal.throwIfAborted()
    const isolated = {
      HOME: cwd,
      TMPDIR: cwd,
      CLAUDE_CONFIG_DIR: cwd,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      PATH: env.PATH,
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY
    }
    const turn = query({
      prompt,
      options: {
        ...claudeReadOnlyOptions('reply-only'),
        cwd,
        abortController,
        model: route.model,
        pathToClaudeCodeExecutable: command,
        spawnClaudeCodeProcess: (options) => spawner.spawn({ ...options, env: isolated }),
        settingSources: [],
        mcpServers: {},
        plugins: [],
        maxTurns: 1,
        env: isolated
      }
    })
    try {
      let answer: string | undefined
      let session: string | undefined
      let complete = false
      for await (const message of turn) {
        signal.throwIfAborted()
        if ('session_id' in message) {
          session ??= message.session_id
          requireThat(session === message.session_id, 'mismatch')
        }
        if (message.type === 'assistant') {
          requireThat(!answer && message.message.model === route.model, 'mismatch')
          const [block, ...extra] = message.message.content
          requireThat(
            !extra.length && block?.type === 'text' && Buffer.byteLength(block.text) <= 16384,
            'invalid'
          )
          answer = block.text
        }
        if (message.type === 'result') {
          requireThat(
            !complete &&
              message.subtype === 'success' &&
              !message.is_error &&
              answer === message.result,
            'invalid'
          )
          complete = true
        }
      }
      requireThat(complete && answer, 'unverified')
      return answer
    } finally {
      turn.close()
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    await rm(cwd, { force: true, recursive: true })
  }
}
