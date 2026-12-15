import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadClaudeAgentSdk } from '../../claude/claude-agent-sdk-loader'
import { createClaudeCodeProcessSpawn } from '../../claude/child-process/claude-agent-sdk-process-spawn'
import { claudeReadOnlyOptions } from '../../claude/claude-structured-read-only-options'
import { claudeEffortLevel } from '../../claude/structured/launch/claude-structured-options'
import { requireThat } from '../contract'
import type { Execution } from './processor'

export async function executeClaude(
  command: string,
  env: Record<string, string>,
  input: Execution
) {
  const { route, signal, prompt } = input
  const effort = route.effort ? claudeEffortLevel(route.effort) : undefined
  requireThat(!route.effort || effort !== undefined, 'unavailable')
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
        ...(effort ? { effort } : {}),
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
          requireThat(!complete && message.message.model === route.model, 'mismatch')
          for (const block of message.message.content) {
            requireThat(answer === undefined, 'invalid')
            if (block.type === 'thinking' || block.type === 'redacted_thinking') {
              continue
            }
            requireThat(block.type === 'text' && Buffer.byteLength(block.text) <= 16384, 'invalid')
            answer = block.text
          }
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
