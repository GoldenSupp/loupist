import type { ExecutionRequest } from '../../shared/rpc-contract/loupist-execution-params'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { readCallerStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import { admissionFence } from '../runtime/agent-conversations/agent-conversation-wait-verdict'
import { observeStructuredSend } from '../native-chat/agent-session-wire/delivery/structured-agent-session-send-observation'
import { sendAgentTurn } from '../runtime/orchestration/turn-delivery/send-agent-turn'
import { resolveLineageRunningSession } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { RpcContext } from '../runtime/rpc/core'
import { rpcCallerOperationKey } from '../runtime/rpc/callers/rpc-caller-identity'
import {
  requireInstalledStructuredHost,
  requireStructuredSessionHost
} from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import { key, owner, requireThat } from './contract'
import { profileReceipts } from './receipt-client'
import { execute, type ExecutionHost } from './invocation'
import { verifyTurn, verifyTurnInterrupt } from './turns'

function caller(ctx: RpcContext) {
  ctx.signal?.throwIfAborted()
  const { caller, callerScope } = ctx
  requireThat(
    !ctx.plugin &&
      caller &&
      ((caller.kind === 'local-cli' && (!callerScope || callerScope.kind === 'owner')) ||
        (caller.kind === 'paired-device' &&
          caller.agent &&
          callerScope?.kind === 'runtime-paired' &&
          ctx.clientKind === 'runtime' &&
          ctx.pairedDeviceId === caller.deviceId &&
          ctx.authenticatedCallerFingerprint)),
    'denied'
  )
  return key(
    'caller',
    caller.kind,
    rpcCallerOperationKey(caller),
    ctx.authenticatedCallerFingerprint
  )
}

async function workspaceProject(ctx: RpcContext, workspaceId: string) {
  const workspace = await ctx.runtime.resolveTerminalWorkspaceLaunchScope(
    `id:${workspaceId}`,
    undefined,
    { readOnly: true }
  )
  requireThat(workspace.id === workspaceId && !workspace.connectionId, 'denied')
  const { repo, folderWorkspace } = workspace
  return () => {
    const catalog = ctx.runtime.requireStore()
    if (folderWorkspace) {
      const current = catalog.getFolderWorkspace?.(folderWorkspace.id)
      requireThat(
        current &&
          !current.isArchived &&
          !current.connectionId &&
          current.folderPath === folderWorkspace.folderPath &&
          (!current.executionHostId || current.executionHostId === 'local'),
        'denied'
      )
      return current.projectId ?? current.projectGroupId
    }
    requireThat(repo && catalog.getRepoForHost?.(repo.id, 'local')?.path === repo.path, 'denied')
    const setups = catalog
      .getProjectHostSetups?.()
      .filter((s) => s.hostId === 'local' && s.repoId === repo.id && s.path === repo.path)
    requireThat(setups?.length === 1 && setups[0]?.setupState === 'ready', 'unavailable')
    return setups[0].projectId
  }
}

export async function executeNative(ctx: RpcContext, request: ExecutionRequest) {
  const { sessionId, workspaceId } = request
  const identity = caller(ctx)
  requireThat(!sessionId.startsWith('bot-group-'), 'denied')
  const host = await requireInstalledStructuredHost(ctx, sessionId)
  const store = host.deps.store
  requireThat(store.getConversation(sessionId)?.location.workspaceId === workspaceId, 'denied')
  const directory = ctx.runtime.requireStore().getProfileStorageDirectory?.()
  requireThat(directory, 'unavailable')
  const hostId = await readCallerStoreInstallationId(
    ctx.runtime.getRuntimeId(),
    getCanonicalUserDataPath()
  )
  requireThat(hostId, 'unavailable')
  const currentProject = await workspaceProject(ctx, workspaceId)
  const projectId = currentProject()
  requireThat(projectId, 'denied')
  const principal = {
    hostId,
    workspaceId,
    projectId,
    viewerId: key('viewer', directory, identity),
    callerKey: identity
  }
  // Admission must match the caller recorded in existing journal receipts.
  const callerKey = `aie:${key('operation', owner(principal))}`
  const receipts = profileReceipts(directory)
  const check = () => {
    receipts.check()
    requireThat(
      caller(ctx) === identity &&
        directory === ctx.runtime.requireStore().getProfileStorageDirectory?.() &&
        currentProject() === projectId &&
        host === requireStructuredSessionHost(ctx, sessionId) &&
        !store.isSessionUnreadable(sessionId) &&
        !store.readOnly &&
        host.deps.sessionMembershipCurrent?.(sessionId) !== false,
      'denied'
    )
    const active = resolveLineageRunningSession({ getRecord: store.getConversation }, sessionId)
    requireThat(
      active.kind === 'here' &&
        active.sessionId === sessionId &&
        active.record.location.workspaceId === workspaceId,
      'stale'
    )
    const record = store.requireWritableRecord(sessionId)
    requireThat(
      record.provider === active.record.provider &&
        record.provider === host.sessionAgent(sessionId) &&
        host.deps.agents.capabilities(record.provider),
      'unavailable'
    )
    return { agent: record.provider, fence: record.lease.runtimeFence }
  }
  check()
  const port: ExecutionHost = {
    principal,
    sessionId,
    check,
    epoch: async () => {
      check()
      return (await (await host.journalReads(sessionId)).cursor()).epoch
    },
    submit: async ({ chat }, body, admitting, beforeRun) => {
      const result = await sendAgentTurn({
        kind: 'structured-session',
        host,
        sessionId,
        callerKey,
        admissionOnly: true,
        turn: {
          body,
          operationId: chat.operationId,
          expectedRuntimeFence: chat.fence,
          expectedEpoch: chat.epoch,
          delivery: 'queue',
          beforeRun,
          admitting
        }
      })
      if (result.kind === 'refused') {
        return [
          'agent_session_operation_unknown',
          'agent_session_ownership_unknown',
          'agent_session_journal_unreadable',
          'agent_session_owner_restart_failed'
        ].includes(result.refusal.code)
          ? 'unknown'
          : 'failed'
      }
      requireThat(
        result.clientMessageId === chat.operationId &&
          result.commandFingerprint === chat.commandFingerprint,
        'mismatch'
      )
      return result.kind === 'queued' ? 'queued' : 'submitted'
    },
    observe: async ({ chat }) => {
      check()
      if (await admissionFence(store, chat, callerKey, ctx.signal)) {
        return null
      }
      return observeStructuredSend(
        host,
        { sessionId, clientMessageId: chat.operationId },
        { throughAnchoredTurns: true, withoutToolOutput: true },
        { signal: ctx.signal }
      )
    },
    wait: async ({ chat }, timeoutMs) => {
      const { watchAgentSend } =
        await import('../runtime/agent-conversations/agent-conversation-wait')
      await watchAgentSend(host, chat, callerKey, timeoutMs, ctx.signal)
      check()
    },
    interrupt: async (run, reserve) => {
      const { chat, binding } = run
      const { turnId, itemId, fence } = binding
      // Chat Stop also withdraws unrelated input and retires the child.
      const supported = () =>
        host.mutations?.supportsTurnInterrupt?.(sessionId) &&
        typeof host.mutations.interruptTurn === 'function' &&
        host.hasSession(sessionId)
      requireThat(supported(), 'not_cancellable')
      const session = await host.conversation(sessionId)
      const child = session.child
      requireThat(
        child && child.phase === 'ready' && !child.close && child.fence === fence,
        'not_cancellable'
      )
      return host.serialize(sessionId, async () => {
        requireThat(
          supported() &&
            (await host.conversation(sessionId)) === session &&
            check().fence === fence &&
            !(await admissionFence(store, chat, callerKey, ctx.signal)),
          'not_cancellable'
        )
        const observed = await observeStructuredSend(
          { journalReads: async () => session.journal.reads, currentWork: host.currentWork },
          { sessionId, clientMessageId: chat.operationId },
          { throughAnchoredTurns: true, withoutToolOutput: true },
          { signal: ctx.signal }
        )
        const evidence = await verifyTurn(run, observed)
        const verifyActive = (work: Awaited<ReturnType<typeof host.currentWork>>) => {
          const active = work?.activeTurn()
          const cursor = session.journal.cursor()
          requireThat(
            supported() &&
              check().fence === fence &&
              (!run.contract || Date.now() < run.contract.deadline) &&
              session.child === child &&
              child.phase === 'ready' &&
              !child.close &&
              !child.outcomeLost &&
              work?.allowsObservation() &&
              work.liveFence === fence &&
              !work.hasActionablePrompt() &&
              active?.turnId === turnId &&
              active.item.itemId === itemId &&
              !active.item.recovered &&
              cursor.epoch === chat.epoch &&
              cursor.sequence === observed.journal.cursor.sequence &&
              work.cursor.epoch === cursor.epoch &&
              work.cursor.sequence === cursor.sequence,
            'not_cancellable'
          )
        }
        verifyActive(await host.currentWork(sessionId, { signal: ctx.signal }))
        await reserve(evidence)
        try {
          requireThat((await host.conversation(sessionId)) === session, 'not_cancellable')
          verifyActive(await host.currentWork(sessionId, { signal: ctx.signal }))
        } catch {
          // The stop is durable but we have not called the adapter.
          return 'refused'
        }
        const outcome = await host.mutations.interruptTurn(
          sessionId,
          host.currentWork,
          turnId,
          undefined,
          { captureRefusal: run.agent === 'claude' }
        )
        return verifyTurnInterrupt(run.agent, turnId, outcome)
      })
    }
  }
  return execute(port, receipts, request, ctx.signal)
}
