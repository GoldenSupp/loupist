import type { KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'

export const CHAT_KNOWLEDGE_DISABLED_ERROR = 'Knowledge is turned off for this chat.'

const READ_ONLY_KNOWLEDGE_ACTIONS = new Set(['sources', 'browse', 'search', 'read', 'cite'])

const READ_ONLY_ENGINE_VERBS = new Set([
  'list',
  'show',
  'history',
  'graph',
  'search',
  'paths',
  'compare',
  'evaluate',
  'models',
  'status'
])

/** True only for read-only World/Lens/source queries; mutations, proposals, imports and setup return false. */
export function isReadOnlyKnowledgeRequest(req: KnowledgeRequest): boolean {
  if (READ_ONLY_KNOWLEDGE_ACTIONS.has(req.action)) {
    return true
  }
  if (req.action === 'world' || req.action === 'lens') {
    return READ_ONLY_ENGINE_VERBS.has(req.verb)
  }
  return false
}

export type KnowledgeRpcAccessDecision =
  | { allowed: true; mode: 'desktop' | 'granted' | 'session-read-only' }
  | { allowed: false; error: string }

/** Enforces per-chat Knowledge ON/OFF, in-app read-only session access, and workspace CLI grants. */
export function decideKnowledgeRpcAccess(input: {
  isDesktop: boolean
  hasWorkspaceGrant: boolean
  sessionId?: string
  sessionAuthenticated: boolean
  sessionKnowledgeEnabled: boolean
  request: KnowledgeRequest
}): KnowledgeRpcAccessDecision {
  if (input.isDesktop) {
    return { allowed: true, mode: 'desktop' }
  }
  if (input.sessionId) {
    if (!input.sessionAuthenticated) {
      return { allowed: false, error: 'denied' }
    }
    if (!input.sessionKnowledgeEnabled) {
      return { allowed: false, error: CHAT_KNOWLEDGE_DISABLED_ERROR }
    }
    if (isReadOnlyKnowledgeRequest(input.request)) {
      return {
        allowed: true,
        mode: input.hasWorkspaceGrant ? 'granted' : 'session-read-only'
      }
    }
    return input.hasWorkspaceGrant
      ? { allowed: true, mode: 'granted' }
      : { allowed: false, error: 'approval_required' }
  }
  return input.hasWorkspaceGrant
    ? { allowed: true, mode: 'granted' }
    : { allowed: false, error: 'approval_required' }
}
