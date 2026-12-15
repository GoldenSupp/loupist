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
