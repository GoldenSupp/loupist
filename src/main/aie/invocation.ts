import { randomUUID } from 'node:crypto'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { Call, ExecutionRequest } from '../../shared/rpc-contract/aie-execution-params'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { key, owner, requireThat, type Principal } from './contract'
import type { Run, Receipts } from './receipts'
import { prepareTurn, verifyTurn, type Evidence, type TurnObservation } from './turns'

export type ExecutionHost = {
  principal: Principal
  sessionId: string
  check(): { agent: string; fence: number }
  epoch(): Promise<string>
  submit(
    run: Run,
    body: AgentJournalMessageItem,
    admitting: () => void
  ): Promise<'unknown' | 'queued' | 'submitted' | 'failed'>
  observe(run: Run): Promise<TurnObservation | null>
  wait(run: Run, timeoutMs: number): Promise<void>
  interrupt?(
    run: Run & { binding: NonNullable<Run['binding']> },
    reserve: (evidence: Evidence) => void
  ): Promise<'requested' | 'refused'>
}

function pending(run: Run) {
  return [
    'unknown',
    'submitted',
    'queued',
    'running',
    'awaiting_confirmation',
    'cancel_requested'
  ].includes(run.status)
}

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

export async function execute(host: ExecutionHost, store: Receipts, request: ExecutionRequest) {
  const scope = key('owner', owner(host.principal))
  requireThat(
    request.workspaceId === host.principal.workspaceId && request.sessionId === host.sessionId,
    'denied'
  )
  const epoch = await host.epoch()
  function access(run: Run) {
    const target = host.check()
    requireThat(
      run.chat.sessionId === host.sessionId &&
        run.agent === target.agent &&
        run.chat.epoch === epoch &&
        target.fence >= run.chat.fence,
      'stale'
    )
    return target
  }
  function read(query: { runId: string } | { requestId: string }) {
    const saved = store.find(scope, query)
    requireThat(saved, 'denied')
    access(saved)
    return saved
  }
  async function invoke(call: Call) {
    const digest = key('call', call)
    const decision = store.transaction(() => {
      const { agent, fence } = host.check()
      requireThat(agent === call.agent, 'denied')
      const old = store.find(scope, call)
      if (old) {
        access(old)
        requireThat(old.digest === digest, 'conflict')
        return { run: old }
      }
      if (call.mode === 'result') {
        requireThat(call.deadline > Date.now(), 'expired')
      }
      const runId = randomUUID()
      const { body, chat } = prepareTurn(call, runId, epoch, fence)
      const run: Run = {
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
      store.insert(scope, run)
      return { run, body }
    })
    const { run, body } = decision
    if (!body) {
      return summary(run)
    }
    const admitting = () => {
      const current = read(run)
      requireThat(
        current.status === 'unknown' &&
          current.revision === 1 &&
          (!current.contract || Date.now() < current.contract.deadline),
        'stale'
      )
    }
    // The reservation is durable before admission. Only this stack may send it.
    admitting()
    const status = await host.submit(run, body, admitting).catch(() => 'unknown' as const)
    return store.transaction(() => {
      const current = read(run)
      if (current.revision === 1 && status !== 'unknown') {
        current.status = status
        store.update(scope, current)
      }
      return summary(current)
    })
  }

  if (request.action === 'call') {
    return invoke(request)
  }
  const original = read(request)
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
    const outcome = await host.interrupt({ ...original, binding }, (evidence) => {
      // Commit on the host's conversation lane immediately before the turn-only handoff.
      store.transaction(() => {
        const run = read(original)
        requireThat(
          !run.stop &&
            run.revision === request.revision &&
            run.status === 'running' &&
            (!run.contract || Date.now() < run.contract.deadline) &&
            evidence.status === 'running' &&
            evidence.binding &&
            key('turn', run.binding) === key('turn', evidence.binding) &&
            evidence.binding.fence === access(run).fence,
          'not_cancellable'
        )
        run.stop = { requestId: request.requestId, revision: request.revision, operationId }
        run.status = 'cancel_requested'
        store.update(scope, run)
      })
    })
    return store.transaction(() => {
      const run = read(original)
      requireThat(run.stop?.operationId === operationId, 'unverified')
      if (outcome === 'refused' && run.status === 'cancel_requested') {
        run.stop.refused = true
        store.update(scope, run)
      }
      return summary(run)
    })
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
  const decision = store.transaction(() => {
    const run = read(original)
    const fresh = run.revision === original.revision
    if (fresh && pending(run)) {
      if (run.stop) {
        if (evidence?.status === 'cancelled') {
          run.status = 'cancelled'
        }
      } else if (run.contract && Date.now() >= run.contract.deadline) {
        run.status = 'expired'
      } else if (evidence) {
        if (evidence.binding) {
          requireThat(evidence.binding.fence <= access(run).fence, 'stale')
        }
        Object.assign(run, evidence)
      }
      if (run.status !== original.status || (!original.binding && run.binding)) {
        store.update(scope, run)
      }
    }
    if (request.action === 'cancel') {
      requireThat(
        run.stop?.requestId === request.requestId && run.stop.revision === request.revision,
        'conflict'
      )
    }
    if (wantsResult && run.result) {
      requireThat(
        fresh && evidence?.result && key('result', run.result) === key('result', evidence.result),
        'unverified'
      )
      if (request.action === 'claim') {
        requireThat(request.requestId === run.requestId, 'mismatch')
        if (run.claimed) {
          return { run }
        }
        run.claimed = true
        store.update(scope, run)
      }
      return { run, result: run.result }
    }
    return { run }
  })
  return { ...summary(decision.run), ...(decision.result ? { result: decision.result } : {}) }
}
