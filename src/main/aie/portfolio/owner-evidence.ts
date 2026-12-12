import { isOrcaSessionId } from '../../../shared/agent-session/identity/orca-session-address'
import { actsForOwner } from '../../../shared/bots/bot-acts-for'
import { readLocalProjectOwner } from './local-project-owner'
import type { PortfolioTarget } from '../../../shared/portfolio/desktop'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { createChatOrcaSessionIdResolver } from '../../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import {
  isRecordedStructuredWorkerSession,
  resolveStructuredWorkerIdentityForSession
} from '../../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'

// The desktop's default list also holds unrecorded work. Private reads need positive attribution.
export function ownerEvidence(
  runtime: OrcaRuntimeService,
  { sessionId, workspace, kind, owner }: PortfolioTarget
) {
  if (kind === 'project') {
    const expected: unknown = JSON.parse(owner)
    if (
      !Array.isArray(expected) ||
      expected.length !== 2 ||
      expected[0] !== 'project' ||
      typeof expected[1] !== 'string'
    ) {
      return null
    }
    const proof = readLocalProjectOwner(runtime, { sessionId, workspace, projectId: expected[1] })
    return proof ? [sessionId, proof] : null
  }
  const db = runtime.getOrchestrationDb()
  const root = createChatOrcaSessionIdResolver()(sessionId)
  if (!isOrcaSessionId(root) || !isOrcaSessionId(sessionId)) {
    return null
  }
  const stamp = db.listBotConversationActsFor([root]).get(root)
  if (
    stamp &&
    (!Array.isArray(stamp.actsFor) ||
      !actsForOwner(stamp.actsFor) ||
      (stamp.listHolder !== undefined && stamp.listHolder !== 'owner'))
  ) {
    return null
  }
  const worker = resolveStructuredWorkerIdentityForSession(sessionId, db)
  if (worker) {
    const run = db.getLatestDispatchForTerminal(worker.handle, worker.paneKey)
    if (
      worker.worktreeId !== workspace ||
      run?.starter_person !== 'owner' ||
      (run.assignee_orca_session_id != null && run.assignee_orca_session_id !== root)
    ) {
      return null
    }
    return [root, worker.handle, worker.paneKey, run.id]
  }
  if (
    !stamp ||
    isRecordedStructuredWorkerSession(root, db) ||
    (root !== sessionId && isRecordedStructuredWorkerSession(sessionId, db))
  ) {
    return null
  }
  return [root]
}
