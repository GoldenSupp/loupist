import { expect, test } from 'vitest'
import { admittedKnowledgeSession, localSetupPolicy } from './desktop-knowledge-policy'
import type { Access, Identity } from './knowledge-boundary'
import { key } from './contract'

test('a one-use setup grant covers only the two approved sources and ends with its session', () => {
  const creator: Identity = {
    actor: 'agent',
    ownerKind: 'project',
    storeWorkspaceId: 'workspace',
    sessionId: 'session',
    epoch: 'epoch',
    principal: {
      hostId: 'host',
      projectId: 'project',
      workspaceId: 'folder:local',
      viewerId: 'viewer',
      callerKey: 'agent'
    }
  }
  const user: Identity = {
    ...creator,
    actor: 'user',
    principal: { ...creator.principal, callerKey: 'user' }
  }
  const session = new AbortController()
  let active = true
  const current = admittedKnowledgeSession(
    session,
    () => true,
    () => {
      if (!active) {
        throw new Error('released')
      }
    }
  )
  const grants = { access: true, retain: false, draft: true }
  const policy = localSetupPolicy(
    {
      profileId: 'profile',
      signal: session.signal,
      current,
      grants,
      creator,
      user,
      approve: async () => false
    },
    { world: 'Observation', lens: 'Perspective' }
  )
  const authority = policy.stage()!.permissions
  const record = { creator, refs: policy.refs, value: policy.value }
  expect(authority.canRead(creator)).toBe(true)
  expect(authority.canRetain(record)).toBe(false)
  grants.retain = true
  expect(authority.canRetain(record)).toBe(true)
  const replacement = structuredClone(record)
  replacement.value.lens.objectId = 'other'
  expect(authority.canRetain(replacement)).toBe(false)
  const review = policy.review('draft')
  expect(policy.stage()).toBeUndefined()
  expect(authority.canRetain(record)).toBe(false)
  const reviewing = review()!.permissions
  expect(reviewing.canRead(creator)).toBe(false)
  expect(reviewing.canRead(user)).toBe(true)
  expect(reviewing.canWrite(user)).toBe(true)
  const access: Access = {
    identity: user,
    draftId: 'draft',
    binding: {
      creator,
      input: policy.input,
      version: 1,
      draftRevision: 1,
      fingerprint: 'a'.repeat(64),
      documentHash: key('knowledge.document', policy.value.document)
    }
  }
  expect(reviewing.canRepair(access)).toBe(false)
  expect(reviewing.authorize(access, 'deliver')).toBe(true)
  active = false
  expect(reviewing.canWrite(user)).toBe(false)
  expect(session.signal.aborted).toBe(true)
  active = true
  expect(reviewing.authorize(access, 'deliver')).toBe(false)
  expect(reviewing.canRead(user)).toBe(false)
  expect(review()).toBeUndefined()
})
