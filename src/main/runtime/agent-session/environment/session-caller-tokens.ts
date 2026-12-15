import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionOwnerObservationIsLive } from '../../../../shared/agent-session/lifecycle/leases/agent-session-lease-adjudication'
import {
  WORKSPACE_SESSION_METHODS,
  type OrchestrationCompatibilityEvidence
} from '../../../../shared/orchestration/orchestration-compatibility-evidence'
import { BoundedMap } from '../../../../shared/collections/bounded-map'

const credentials = new BoundedMap<string, Buffer>({ maxEntries: 4_000 })

function credentialKey(sessionId: string, spawnToken: string): string {
  return `${sessionId}\0${spawnToken}`
}

function digestToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest()
}

/** Issues an ephemeral host credential bound to one session launch (`sessionId` + `spawnToken`). */
export function issueSessionCallerToken(sessionId: string, spawnToken: string): string {
  const token = randomBytes(32).toString('base64url')
  credentials.set(credentialKey(sessionId, spawnToken), digestToken(token))
  return token
}

/** Revokes the credential issued for a specific session launch. */
export function revokeSessionCallerToken(sessionId: string, spawnToken: string): void {
  credentials.delete(credentialKey(sessionId, spawnToken))
}

/** Constant-time verification against the currently active launch's host-minted token digest. */
export function verifySessionCallerToken(input: {
  sessionId: string
  token: string | undefined
  activeSpawnToken: string | null | undefined
}): boolean {
  if (!input.token || !input.activeSpawnToken) {
    return false
  }
  const expected = credentials.get(credentialKey(input.sessionId, input.activeSpawnToken))
  if (!expected) {
    return false
  }
  const actual = digestToken(input.token)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export type VerifiedSessionLaunch = Readonly<{
  spawnToken: string
  fence: number
}>

export function hasSessionCallerEvidence(
  evidence: OrchestrationCompatibilityEvidence | undefined
): boolean {
  return Boolean(
    evidence?.agentSessionId !== undefined ||
    evidence?.sessionCallerToken !== undefined ||
    evidence?.structuredSession === true
  )
}

export function hasActiveSessionCallerCredential(sessionId: string, spawnToken: string): boolean {
  return credentials.has(credentialKey(sessionId, spawnToken))
}

export function requiresVerifiedSessionCallerLaunch(
  method: string,
  evidence: OrchestrationCompatibilityEvidence | undefined
): boolean {
  return Boolean(
    evidence?.sessionCallerToken !== undefined ||
    method.startsWith('investment.') ||
    WORKSPACE_SESSION_METHODS.has(method)
  )
}

export function verifyLiveSessionCallerLaunch(
  sessionId: string,
  record: AgentSessionRecord,
  evidence: OrchestrationCompatibilityEvidence | undefined
): VerifiedSessionLaunch | undefined {
  if (!agentSessionOwnerObservationIsLive(record.lease)) {
    return undefined
  }
  const spawnToken = record.lease.ownerProcess?.spawnToken
  const verified = verifySessionCallerToken({
    sessionId,
    token:
      typeof evidence?.sessionCallerToken === 'string' ? evidence.sessionCallerToken : undefined,
    activeSpawnToken: spawnToken
  })
  return verified && spawnToken
    ? Object.freeze({ spawnToken, fence: record.lease.runtimeFence })
    : undefined
}

export function isLiveSessionCallerVerified(
  sessionId: string,
  record: AgentSessionRecord,
  evidence: OrchestrationCompatibilityEvidence | undefined
): boolean {
  return verifyLiveSessionCallerLaunch(sessionId, record, evidence) !== undefined
}
