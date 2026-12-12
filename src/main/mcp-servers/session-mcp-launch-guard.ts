import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionLeaseAdmitsWriter } from '../../shared/agent-session/lifecycle/leases/agent-session-lease-adjudication'
import type { AgentSessionRecordStore } from '../runtime/agent-session/records/agent-session-record-store'
import type { StructuredAgentLaunchSources } from '../runtime/agent-session/launch/structured-agent-launch-composition'
import type { SessionMcpTools } from './session-mcp-tools'

// Capture before resolving tools. Another spawn can replace this lease during any subsequent await.
export function sessionMcpLaunchGuard(
  store: Pick<AgentSessionRecordStore, 'requireWritableRecord'>,
  record: AgentSessionRecord,
  spawnToken: string,
  scope?: { hostId: string; stateDirectory: string }
): () => boolean {
  const { sessionId, provider } = record
  const { workspaceId, workspaceKind, executionHostId, wslDistro } = record.location
  const hostId = scope?.hostId
  const stateDirectory = scope?.stateDirectory
  const fence = record.lease.runtimeFence
  let expired = false
  return () => {
    if (expired) {
      return false
    }
    try {
      const current = store.requireWritableRecord(sessionId)
      const { lease, location } = current
      expired = !(
        scope?.hostId === hostId &&
        scope?.stateDirectory === stateDirectory &&
        current.sessionId === sessionId &&
        current.provider === provider &&
        location.workspaceId === workspaceId &&
        location.workspaceKind === workspaceKind &&
        location.executionHostId === executionHostId &&
        location.wslDistro === wslDistro &&
        lease.sessionId === sessionId &&
        lease.runtimeFence === fence &&
        !lease.unreconciled &&
        ((lease.claimStatus === 'reserved' && lease.reservedSpawnToken === spawnToken) ||
          (agentSessionLeaseAdmitsWriter(lease) &&
            lease.ownerProcess?.spawnToken === spawnToken &&
            (hostId === undefined || lease.ownerProcess.hostId === hostId)))
      )
    } catch {
      expired = true
    }
    return !expired
  }
}

export function sessionMcpLaunchResolver(
  sources: Pick<StructuredAgentLaunchSources, 'resolveToolServers' | 'toolScope'> & {
    store: Pick<AgentSessionRecordStore, 'requireWritableRecord'>
  },
  record: AgentSessionRecord,
  empty: SessionMcpTools,
  spawnToken?: string
) {
  const current = spawnToken
    ? sessionMcpLaunchGuard(sources.store, record, spawnToken, sources.toolScope)
    : undefined
  const { sessionId } = record
  return async (
    cwd: string,
    relays: boolean,
    readOnly: boolean,
    pin: (front: string | null) => void
  ) => {
    const tools =
      readOnly || !sources.resolveToolServers
        ? empty
        : await sources.resolveToolServers(record, cwd, relays, spawnToken, current)
    if (!current) {
      return tools.forLaunchRead(sessionId)
    }
    const offer = tools.forLaunch(sessionId, current)
    // An agent given a daemon start's tool front may only run under that start.
    if (current()) {
      pin(offer.front)
    }
    return offer
  }
}
