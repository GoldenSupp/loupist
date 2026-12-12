import type {
  AgentSessionAttachResult,
  AgentSessionMutationResult
} from '../../../shared/agent-session/agent-session-wire'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import type { RpcContext } from '../../runtime/rpc/core'
import type { PreparedStructuredAgentSessionCreate } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { projectOwnerSource } from './project-owner-source'
import { currentProjectRoot, projectAssignment } from './local-project-owner'
import { recordProjectRoot } from './project-root-record'

// This observer cannot turn a failure of private attribution into a failed or retried chat.
export function observeProjectCreation(
  ctx: RpcContext,
  prepared: PreparedStructuredAgentSessionCreate
) {
  try {
    const { runtime, caller, connectionId } = ctx
    const source = projectOwnerSource(runtime)
    if (
      !source ||
      !connectionId ||
      caller?.kind !== 'desktop' ||
      ctx.clientKind !== 'runtime' ||
      ctx.clientId !== 'desktop-renderer' ||
      ctx.pairedDeviceId ||
      ctx.callerScope ||
      ctx.plugin ||
      ctx.replayedMutationReceipt ||
      !prepared.atRest ||
      !prepared.tab ||
      prepared.hostLaunchDirectory
    ) {
      return null
    }
    const { host, attachParams } = prepared
    const { envelope, location } = attachParams
    const { sessionId, clientOperationId, payloadFingerprint } = envelope
    const current = () =>
      getActiveRpcCaller() === caller &&
      projectOwnerSource(runtime) === source &&
      !ctx.signal?.aborted &&
      source.currentConnection(connectionId) &&
      host === getStructuredAgentSessionHost()
    const store = host.deps.store
    if (
      !current() ||
      prepared.tab.workspaceId !== location.workspaceId ||
      envelope.expectedRuntimeFence !== null ||
      attachParams.adopt ||
      attachParams.fork ||
      attachParams.providerHandle ||
      attachParams.hostTab === false ||
      store.selectWritableRecord(sessionId).kind !== 'missing' ||
      store.deletedChats.hasSession(sessionId) ||
      store.getOperationRow(ctx.clientId, clientOperationId)
    ) {
      return null
    }
    const assigned = projectAssignment(runtime, sessionId, location)
    if (!assigned) {
      return null
    }
    const database = runtime.getOrchestrationDbForReceipts()
    if (database.listBotConversationActsFor([sessionId]).has(sessionId)) {
      return null
    }
    const callerKey = ctx.clientId
    return (result: AgentSessionMutationResult<AgentSessionAttachResult>) => {
      try {
        if (
          !result.ok ||
          result.replayed !== false ||
          result.value.sessionId !== sessionId ||
          !result.value.tabId ||
          result.value.tabId !== host.getSessionTabId(sessionId) ||
          !current()
        ) {
          return
        }
        const operation = store.getOperationRow(callerKey, clientOperationId)
        if (
          operation?.outcome.status !== 'succeeded' ||
          operation.outcome.sessionId !== sessionId ||
          operation.fingerprint !== payloadFingerprint
        ) {
          return
        }
        const root = currentProjectRoot(runtime, sessionId)
        if (
          root?.host === host &&
          root.database === database &&
          root.assigned.fingerprint === assigned.fingerprint &&
          root.row.provider === attachParams.agent &&
          root.row.createdAt === operation.recordedAt &&
          current()
        ) {
          recordProjectRoot(database, sessionId, root.binding)
        }
      } catch {
        // Leave a successfully created chat ordinary if its private attribution cannot be saved.
      }
    }
  } catch {
    return null
  }
}
