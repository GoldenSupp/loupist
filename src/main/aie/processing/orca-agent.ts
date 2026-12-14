import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { isNamingOnlyTextAgent } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { WorldProcessingIsolation } from '../../../shared/world-processing'
import type { AcpLaunchSpec } from '../../acp/launch/acp-launch-contract'
import { createAcpAgentConnection } from '../../acp/process/acp-agent-connection'
import { isAcpToolWork } from '../../acp/session/acp-tool-free-run'
import {
  acpTextTaskCompletion,
  denyAcpTextTaskPermission,
  rejectAcpTextTaskWork,
  TASK_ENV_TO_DELETE
} from '../../acp/text-task/acp-text-task-policy'
import { runGrokTextTask } from '../../grok/grok-text-task'
import { parsePiModelOptionId } from '../../pi/rpc/options/rpc-model-options'
import { runGenerationRequest } from '../../text-generation/agent-generation-request'
import { spawnSourceControlAgent } from '../../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../../text-generation/execution/source-control-generation-lanes'
import { SOURCE_CONTROL_GENERATION_TIMEOUT_MS } from '../../text-generation/execution/source-control-generation-limits'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import { requireThat } from '../contract'
import type { Execution } from './processor'

export const WORLD_PROCESSING_AGENTS = [
  'claude',
  'codex',
  'gemini',
  'antigravity',
  'grok',
  'cursor',
  'pi',
  'opencode',
  'opencode2',
  'copilot',
  'kimi',
  'dsh',
  'jcode',
  'omp'
] as const

const TOOL_FREE_AGENTS = new Set(['pi', 'claude', 'antigravity', 'gemini'])

const AGENT_DEFAULT_PROVIDERS: Readonly<Record<string, string>> = {
  claude: 'anthropic',
  codex: 'openai',
  gemini: 'google',
  antigravity: 'antigravity',
  grok: 'xai',
  cursor: 'cursor',
  copilot: 'github-copilot',
  kimi: 'moonshot',
  dsh: 'deepseek',
  omp: 'omp'
}

export function isolationForWorldAgent(agent: string): WorldProcessingIsolation {
  return TOOL_FREE_AGENTS.has(agent) ? 'tool-free' : 'read-only-sandbox'
}

export function providerForWorldAgent(agent: string, modelId?: string): string {
  if (agent === 'pi' && modelId) {
    try {
      return parsePiModelOptionId(modelId).provider
    } catch {
      return 'pi'
    }
  }
  if ((agent === 'opencode' || agent === 'opencode2') && modelId?.includes('/')) {
    const prefix = modelId.split('/', 1)[0]?.toLowerCase()
    if (prefix && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(prefix)) {
      return prefix
    }
  }
  return AGENT_DEFAULT_PROVIDERS[agent] ?? agent
}

// Unwraps a single outer ```json ... ``` fence without extracting arbitrary prose fragments.
export function stripSingleMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const match = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i)
  return match ? match[1].trim() : trimmed
}

export async function executeOrcaCliExtraction(
  agentId: TuiAgent,
  env: Record<string, string>,
  input: Execution,
  agentCommandOverride?: string
): Promise<string> {
  requireThat(!isNamingOnlyTextAgent(agentId), 'unavailable')
  input.signal.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'loupist-world-'))
  const laneId = randomUUID()
  const cancel = () => cancelLocalGeneration('world-extraction', cwd, laneId)
  input.signal.addEventListener('abort', cancel, { once: true })
  try {
    await input.beforeSend()
    input.signal.throwIfAborted()
    const result = await runGenerationRequest({
      params: {
        agentId,
        model: input.route.model,
        ...(agentCommandOverride ? { agentCommandOverride } : {})
      },
      prompt: input.prompt,
      target: { kind: 'local', cwd, env, laneId },
      operation: 'world-extraction',
      spawnAgent: spawnSourceControlAgent,
      shouldExecute: () => !input.signal.aborted
    })
    input.signal.throwIfAborted()
    requireThat(result.success, 'failed')
    return stripSingleMarkdownJsonFence(result.rawOutput)
  } finally {
    input.signal.removeEventListener('abort', cancel)
    await rm(cwd, { recursive: true, force: true })
  }
}

export async function executeGrokExtraction(
  launch: ProviderProcessLaunch & { prefixArgs: string[] },
  input: Execution
): Promise<string> {
  input.signal.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'loupist-world-grok-'))
  try {
    await input.beforeSend()
    input.signal.throwIfAborted()
    const raw = await runGrokTextTask({
      launch,
      cwd,
      prompt: input.prompt,
      sessionId: randomUUID(),
      signal: input.signal,
      timeoutMs: SOURCE_CONTROL_GENERATION_TIMEOUT_MS
    })
    return stripSingleMarkdownJsonFence(raw)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

export async function executeAcpToolFreeExtraction(
  spec: AcpLaunchSpec,
  command: string,
  prefixArgs: string[],
  env: Record<string, string>,
  input: Execution
): Promise<string> {
  input.signal.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), `loupist-world-${spec.agent}-`))
  const failed = new AbortController()
  const deadline = AbortSignal.timeout(SOURCE_CONTROL_GENERATION_TIMEOUT_MS)
  const taskSignal = AbortSignal.any([input.signal, failed.signal, deadline])
  let connection: ReturnType<typeof createAcpAgentConnection> | undefined
  let sessionId = ''
  let unsubscribe = () => {}
  let completed = false
  try {
    await input.beforeSend()
    taskSignal.throwIfAborted()
    const promptId = randomUUID()
    const terminal = Promise.withResolvers<{ stopReason: string }>()
    const connectionEnv = { ...env, ...spec.env }
    connection = createAcpAgentConnection(
      {
        command,
        args: [...prefixArgs, ...spec.args({ fullAccess: false, pluginDirs: [] })],
        cwd,
        env: connectionEnv,
        envToDelete: TASK_ENV_TO_DELETE
      },
      {
        clientInfo: { name: 'loupist-world-processing', version: '1' },
        signIn: spec.signIn,
        onPermission: (request) => denyAcpTextTaskPermission(request),
        onRequest: () => rejectAcpTextTaskWork(failed),
        onExtensionNotification: (method, params) => {
          const done = acpTextTaskCompletion(spec.dialect, sessionId, promptId, method, params)
          if (done) {
            terminal.resolve(done)
          }
        }
      }
    )
    let output = ''
    unsubscribe = connection.subscribe((event) => {
      const params = event.kind === 'known' ? event.notification : event.raw
      const done = acpTextTaskCompletion(
        spec.dialect,
        sessionId,
        promptId,
        'session/update',
        params
      )
      if (done) {
        terminal.resolve(done)
      }
      if (params.sessionId !== sessionId) {
        return
      }
      if (isAcpToolWork(params.update)) {
        failed.abort(new Error('Tools are disallowed during world extraction'))
        return
      }
      if (
        event.kind === 'known' &&
        event.notification.update.sessionUpdate === 'agent_message_chunk'
      ) {
        const content = event.notification.update.content
        if (content.type === 'text') {
          if (Buffer.byteLength(output) + Buffer.byteLength(content.text) > 16384) {
            failed.abort(new Error('World extraction output exceeded limit'))
          } else {
            output += content.text
          }
        }
      }
    })
    const initialized = await waitForPromiseWithSignal(connection.initialize(), taskSignal)
    const authMethodId = spec.authMethod?.({
      advertised: initialized.authMethods?.map((method) => method.id) ?? [],
      env: connectionEnv,
      antigravityChatAuth: undefined
    })
    const started = await waitForPromiseWithSignal(
      connection.start({
        cwd,
        mcpServers: [],
        authMethodId,
        authMethodUnavailableMessage: spec.authMethodUnavailableMessage
      }),
      taskSignal
    )
    sessionId = started.sessionId
    const hasModelConfig = started.response.configOptions?.some((opt) => opt.id === 'model')
    if (hasModelConfig && input.route.model && !['default', 'auto'].includes(input.route.model)) {
      await waitForPromiseWithSignal(
        connection.setConfigOption('model', input.route.model),
        taskSignal
      )
    }
    const response = await waitForPromiseWithSignal(
      Promise.race([
        connection.prompt([{ type: 'text', text: input.prompt }], {
          promptId,
          requestId: promptId
        }),
        terminal.promise
      ]),
      taskSignal
    )
    taskSignal.throwIfAborted()
    requireThat(!['cancelled', 'error', 'rate_limit'].includes(response.stopReason), 'failed')
    completed = true
    return stripSingleMarkdownJsonFence(output)
  } finally {
    unsubscribe()
    if (connection && sessionId && !completed) {
      await connection.cancel().catch(() => {})
    }
    await connection?.close().catch(() => false)
    await rm(cwd, { recursive: true, force: true })
  }
}
