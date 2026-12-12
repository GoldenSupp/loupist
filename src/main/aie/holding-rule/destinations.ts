import { runProcess } from '@orca/process-host'
import { Notification } from 'electron'
import { AieExecutionParams, resultSchema } from '../../../shared/rpc-contract/aie-execution-params'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { showDesktopNotification } from '../../notifications/desktop-notification'
import { sendAgentTurn } from '../../runtime/orchestration/turn-delivery/send-agent-turn'
import { key, parseResult, requireThat } from '../contract'
import { execute, type ExecutionHost } from '../invocation'
import type { SavedObservation } from '../portfolio/saved-channel'
import { profileReceipts } from '../receipt-client'
import { holdingOwner, type HoldingEvent } from './receipts'
import { holdingRulesEnabled } from './qualification'

const checkSigns = `$1 == -1 { negative = 1 }
END { printf "{\\"type\\":\\"aie.result\\",\\"version\\":1,\\"runId\\":\\"%s\\",\\"result\\":{\\"negative\\":%s}}", run, negative ? "true" : "false" }`

async function program(observation: SavedObservation, runId: string, signal: AbortSignal) {
  const signs = observation.view.positions.map(({ holding }) => {
    const value = holding.quantity.value
    return value.startsWith('-') && /[1-9]/.test(value) ? -1 : 1
  })
  const output = await runProcess({
    program: '/usr/bin/awk',
    args: ['-v', `run=${runId}`, checkSigns],
    input: `${signs.join('\n')}\n`,
    env: { LC_ALL: 'C' },
    cwd: '/',
    maxOutputBytes: 4096,
    timeoutMs: 5000,
    killOnOutputLimit: true,
    signal
  })
  signal.throwIfAborted()
  requireThat(
    output.code === 0 &&
      !output.signal &&
      !output.timedOut &&
      !output.outputTruncated &&
      !output.stdoutTruncated &&
      !output.stderrTruncated &&
      !output.stderr,
    'unverified'
  )
  const schema = resultSchema.parse({
    type: 'object',
    additionalProperties: false,
    required: ['negative'],
    properties: { negative: { type: 'boolean' } }
  })
  const value = parseResult(schema, runId, output.stdout)
  requireThat(value && value.negative === signs.includes(-1), 'unverified')
  return value.negative
}

export function existingChat(observation: SavedObservation) {
  const { sessionId } = observation.view.scope
  const host = getStructuredAgentSessionHost()
  requireThat(host, 'offline')
  const record = host.deps.store.requireWritableRecord(sessionId)
  const agent = host.sessionAgent(sessionId)
  requireThat(agent && record.provider === agent && host.deps.agents.capabilities(agent), 'offline')
  return { host, agent, fence: record.lease.runtimeFence }
}

export type Chat = ReturnType<typeof existingChat>
type Run = NonNullable<HoldingEvent['settlement']>

export async function deliverHolding(
  observation: SavedObservation,
  event: HoldingEvent,
  run: Run,
  chat: Chat | undefined,
  signal: AbortSignal,
  check: () => void,
  fresh: () => Promise<void>
) {
  const { mode } = event.holding
  await fresh()
  check()
  requireThat(holdingRulesEnabled(), 'denied')
  if (mode === 'notify') {
    requireThat(Notification.isSupported(), 'offline')
    const notice = new Notification({
      title: 'Loupist',
      body: 'Saved holdings reached your threshold.',
      silent: true
    })
    requireThat(await showDesktopNotification(notice, check), 'offline')
    return 'notified' as const
  }
  let input = 'Review the saved holdings threshold crossing. Do not trade or modify anything.'
  if (mode !== 'chat') {
    const negative = await program(observation, run.runId, signal)
    check()
    if (mode === 'program') {
      return 'verified' as const
    }
    input = `Verified local check of saved holdings found negative quantities: ${negative}. Summarize this finding. Do not trade or modify anything.`
    await fresh()
  }
  requireThat(chat, 'offline')
  const { host, agent, fence } = chat
  const { sessionId, workspace } = observation.view.scope
  const principal = {
    ...holdingOwner(event),
    workspaceId: workspace,
    callerKey: key('holding-chat', event.route, sessionId)
  }
  const port: ExecutionHost = {
    principal,
    sessionId,
    check: () => {
      check()
      return { agent, fence }
    },
    epoch: async () => {
      check()
      return (await (await host.journalReads(sessionId)).cursor()).epoch
    },
    submit: async ({ chat: binding }, body, admitting, beforeRun) => {
      await fresh()
      check()
      const answer = await sendAgentTurn({
        kind: 'structured-session',
        host,
        sessionId,
        callerKey: principal.callerKey,
        admissionOnly: true,
        turn: {
          body,
          operationId: binding.operationId,
          expectedRuntimeFence: fence,
          expectedEpoch: binding.epoch,
          delivery: 'queue',
          admitting,
          beforeRun
        }
      })
      if (answer.kind === 'refused') {
        return 'unknown'
      }
      requireThat(
        answer.clientMessageId === binding.operationId &&
          answer.commandFingerprint === binding.commandFingerprint,
        'unverified'
      )
      return answer.kind === 'queued' ? 'queued' : 'submitted'
    },
    observe: async () => {
      throw new Error('unsupported')
    },
    wait: async () => {
      throw new Error('unsupported')
    }
  }
  const request = AieExecutionParams.parse({
    version: 1,
    action: 'call',
    mode: 'dispatch',
    agent,
    input,
    queue: true,
    workspaceId: workspace,
    sessionId,
    requestId: run.requestId
  })
  const receipt = await execute(port, profileReceipts(observation.directory), request, signal)
  check()
  requireThat(
    receipt.requestId === run.requestId &&
      (receipt.status === 'submitted' || receipt.status === 'queued'),
    'unverified'
  )
  return 'submitted' as const
}
