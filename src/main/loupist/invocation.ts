import { randomUUID } from 'node:crypto'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { Call, ExecutionRequest } from '../../shared/rpc-contract/loupist-execution-params'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { key, owner, requireThat, type Principal } from './contract'
import type { Run } from './receipts'
import type { ReceiptClient } from './receipt-client'
import { pending, type Operation } from './receipt-operations'
import { prepareTurn, verifyTurn, type Evidence, type TurnObservation } from './turns'

export type ExecutionHost = {
  principal: Principal
  sessionId: string
  check(): { agent: string; fence: number }
  epoch(): Promise<string>
  submit(
    run: Run,
    body: AgentJournalMessageItem,
    admitting: () => void,
    beforeRun: () => Promise<void>
  ): Promise<'unknown' | 'queued' | 'submitted' | 'failed'>
  observe(run: Run): Promise<TurnObservation | null>
  wait(run: Run, timeoutMs: number): Promise<void>
  interrupt?(
    run: Run & { binding: NonNullable<Run['binding']> },
    reserve: (evidence: Evidence) => Promise<void>
  ): Promise<'requested' | 'refused'>
}

// The journal's final admission hook is synchronous. Any local transition invalidates it before SQL.
const admittingRuns = new Set<string>()

function summary(run: Run) {
  const { runId, requestId, version, agent, status, revision, claimed } = run
  return {
    version,
    runId,
    requestId,
    agent,
    sessionId: run.chat.sessionId,
    status,
    revision,
    claimed: !!claimed,
    ...(run.stop?.refused ? { stopRefused: true } : {})
  }
}

export async function execute(
  host: ExecutionHost,
  store: ReceiptClient,
  request: ExecutionRequest,
  signal?: AbortSignal
) {
  const scope = key('owner', owner(host.principal))
  requireThat(
    request.workspaceId === host.principal.workspaceId && request.sessionId === host.sessionId,
    'denied'
  )
  const epoch = await host.epoch()
  function current() {
    signal?.throwIfAborted()
    store.check()
    return host.check()
  }
  function access(run: Run) {
    const target = current()
    requireThat(
      run.chat.sessionId === host.sessionId &&
        run.agent === target.agent &&
        run.chat.epoch === epoch &&
        target.fence >= run.chat.fence,
      'stale'
    )
    return target
  }
  async function apply(op: Operation) {
    const { agent, fence } = current()
    const decision = await store.request(
      {
        scope,
        op,
        agent,
        fence,
        sessionId: host.sessionId,
        epoch,
        beforeDispatch() {
          const target = current()
          requireThat(
            target.agent === agent &&
              (op.kind === 'stop' ? target.fence === fence : target.fence >= fence),
            'stale'
          )
        }
      },
      signal
    )
    access(decision.run)
    return decision
  }

  async function invoke(call: Call) {
    const { agent, fence } = current()
    requireThat(agent === call.agent, 'denied')
    const digest = key('call', call)
    const runId = randomUUID()
    const { body, chat } = prepareTurn(call, runId, epoch, fence)
    const candidate: Run = {
      version: 1,
      runId,
      requestId: call.requestId,
      digest,
      agent,
      chat,
      status: 'unknown',
      revision: 1,
      ...(call.mode === 'result'
        ? { contract: { deadline: call.deadline, schema: call.schema } }
        : {})
    }
    const { run, reserved } = await apply({ kind: 'reserve', run: candidate })
    if (!reserved) {
      return summary(run)
    }
    let rejected = false
    let admitted = false
    const checkAdmission = () => {
      requireThat(admittingRuns.has(run.runId) && !rejected, 'stale')
      if (
        access(run).fence !== run.chat.fence ||
        (run.contract && Date.now() >= run.contract.deadline)
      ) {
        rejected = true
        throw new Error('stale')
      }
    }
    const admitting = () => {
      checkAdmission()
      admitted = true
    }
    const beforeRun = async () => {
      const { run: current } = await apply({ kind: 'read', query: { runId } })
      requireThat(current.status === 'unknown' && current.revision === 1, 'stale')
      checkAdmission()
    }
    // The reservation is durable before admission. Only this stack may send it.
    admittingRuns.add(run.runId)
    let status: Awaited<ReturnType<ExecutionHost['submit']>>
    try {
      checkAdmission()
      status = await host.submit(run, body, admitting, beforeRun)
    } catch {
      status = 'unknown'
    } finally {
      admittingRuns.delete(run.runId)
    }
    // A lost reply after admission is uncertain, even if a later check fails.
    if (rejected && !admitted && (status === 'unknown' || status === 'failed')) {
      requireThat((await host.epoch()) === epoch, 'stale')
      status = 'failed'
    }
    return summary((await apply({ kind: 'submitted', runId, status })).run)
  }

  if (request.action === 'call') {
    return invoke(request)
  }
  const { run: original } = await apply({ kind: 'read', query: request })
  if (request.action === 'cancel' && !original.stop) {
    const { binding } = original
    requireThat(
      host.interrupt &&
        original.status === 'running' &&
        original.revision === request.revision &&
        binding &&
        binding.fence === access(original).fence,
      'not_cancellable'
    )
    const operationId = mintAgentSessionOperationId(Date.now())
    const refusedBeforeInterrupt = new Error('not_cancellable')
    const outcome = await host
      .interrupt({ ...original, binding }, async (evidence) => {
        // Commit on the host's conversation lane immediately before the turn-only handoff.
        await apply({
          kind: 'stop',
          runId: original.runId,
          evidence,
          stop: { requestId: request.requestId, revision: request.revision, operationId }
        })
        if (
          access(original).fence !== binding.fence ||
          (original.contract && Date.now() >= original.contract.deadline)
        ) {
          throw refusedBeforeInterrupt
        }
      })
      .catch((error: unknown) => {
        if (error !== refusedBeforeInterrupt) {
          throw error
        }
        return 'refused' as const
      })
    if (outcome === 'refused') {
      requireThat((await host.epoch()) === epoch, 'stale')
    }
    const { run } = await apply({
      kind: 'interrupted',
      runId: original.runId,
      operationId,
      refused: outcome === 'refused'
    })
    return summary(run)
  }
  if (request.action === 'wait' && request.timeoutMs && pending(original)) {
    const timeout = Math.min(
      request.timeoutMs,
      (original.contract?.deadline ?? Infinity) - Date.now()
    )
    if (timeout > 0) {
      await host.wait(original, timeout)
    }
    access(original)
  }
  const wantsResult = request.action === 'results' || request.action === 'claim'
  const verify = pending(original) || (wantsResult && !!original.result)
  let evidence: Evidence | undefined
  if (verify) {
    const observation = await host.observe(original)
    if (observation) {
      evidence = await verifyTurn(original, observation)
    }
    requireThat((await host.epoch()) === epoch, 'stale')
  }
  if (evidence && (evidence.status !== 'unknown' || evidence.binding)) {
    admittingRuns.delete(original.runId)
  }
  const decision = await apply({
    kind: 'observe',
    runId: original.runId,
    revision: original.revision,
    evidence,
    request
  })
  if (decision.result) {
    requireThat((await host.epoch()) === epoch, 'stale')
  }
  access(decision.run)
  return { ...summary(decision.run), ...(decision.result ? { result: decision.result } : {}) }
}
