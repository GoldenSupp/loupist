import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { createKnowledgeSetup } from './knowledge-adapter'
import { KnowledgeFailure, type KnowledgeHost, type Decision } from './knowledge-boundary'
import { createKnowledgeResolution } from './knowledge-resolution'
import { KnowledgeReceipts } from './knowledge-receipts'
import { Receipts } from './receipts'

const agent = {
  hostId: 'local',
  projectId: 'project',
  workspaceId: 'folder:fixture',
  viewerId: 'viewer',
  callerKey: 'agent'
}
const user = { ...agent, callerKey: 'ui' }
const input = {
  version: 1,
  requestId: 'stage',
  base: 0,
  vaultId: 'vault',
  worldRef: 'w1',
  lensRef: 'l1'
} as const
const draftId = 'd'.repeat(64)
const previewHash = 'e'.repeat(64)
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const close of cleanup.splice(0)) {
    close()
  }
})

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-'))
  const path = join(dir, 'receipts.db')
  let store = new Receipts(path)
  cleanup.push(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const state: {
    allowed: boolean
    sessionId: string
    fingerprint: string
    revision: number
    head: number
    failure: string
    confirmations: string[]
    pending: Decision['apply'] | undefined
    committed: Decision['receipt']
  } = {
    allowed: true,
    sessionId: 'session',
    fingerprint: 'a'.repeat(64),
    revision: 1,
    head: 0,
    failure: '',
    confirmations: [],
    pending: undefined,
    committed: undefined
  }
  const document = { settings: 'off' as const, pins: [] }
  const draft = () => ({
    draftId,
    base: 0,
    revision: state.revision,
    document,
    intent: '',
    questions: [],
    rollbackFrom: null
  })
  const host: KnowledgeHost = {
    authenticate: (principal) => ({
      principal,
      actor: principal.callerKey === 'agent' ? 'agent' : 'user',
      ownerKind: 'project',
      sessionId: state.sessionId,
      storeWorkspaceId: 'workspace',
      epoch: 'one'
    }),
    resolve: () => (state.allowed ? { document, fingerprint: state.fingerprint } : undefined),
    authorize: (access) => state.allowed && access.binding.fingerprint === state.fingerprint,
    decide: async ({ requestId }) => ({ requestId, choice: 'approve' }),
    preview: () => ({
      display: {
        draft: draft(),
        before: { revision: 0, state: { available: { settings: 'blank', pins: [] } } },
        previewHash
      },
      confirm(_access, requestId) {
        state.confirmations.push(requestId)
        state.pending = { version: 1, requestId, base: 0, draftId, previewHash }
        if (state.failure === 'lost-confirm') {
          throw new Error('private')
        }
        if (state.failure === 'mixed-confirm') {
          return { ...state.pending, requestId: 'unrelated' }
        }
        return state.pending
      }
    }),
    call(_access, request) {
      switch (request.action) {
        case 'stage':
          if (state.failure === 'lost-stage') {
            throw new Error('private')
          }
          return { draftId }
        case 'draft':
          return state.committed ? null : draft()
        case 'receipt':
          return state.committed ?? null
        case 'inspect':
          return {
            revision: state.head,
            state: {
              available:
                state.failure === 'wrong-head'
                  ? {
                      settings: {
                        fields: {
                          version: 1,
                          fields: [{ id: 'custom', label: 'Custom', kind: 'text' }],
                          view: null,
                          operations: []
                        }
                      },
                      pins: []
                    }
                  : document
            }
          }
        case 'apply': {
          const { action: _action, ...apply } = request
          if (!state.pending) {
            throw new KnowledgeFailure('unconfirmed')
          }
          expect(apply).toEqual(state.pending)
          state.pending = undefined
          if (state.failure === 'stale' || state.failure === 'conflict') {
            throw new KnowledgeFailure(state.failure)
          }
          state.head++
          state.committed = {
            operation: 'apply',
            draftId,
            requestId: apply.requestId,
            revision: state.head,
            draftRevision: 1,
            digest: 'f'.repeat(64)
          }
          if (state.failure === 'lost-apply') {
            throw new Error('private')
          }
          return state.committed
        }
      }
    }
  }
  return {
    state,
    host,
    get store() {
      return store
    },
    adapter: createKnowledgeSetup(store, host),
    reopen() {
      store.close()
      store = new Receipts(path)
      return createKnowledgeSetup(store, host)
    }
  }
}

test('uncertain stage binds the original immutable inputs and resolution before retry', async () => {
  const { state, adapter, reopen } = fixture()
  state.failure = 'lost-stage'
  await expect(adapter.port.stage(agent, input)).rejects.toThrow('unavailable')
  const { port } = reopen()
  state.failure = ''
  await expect(port.stage(agent, { ...input, lensRef: 'alias' })).rejects.toThrow('conflict')
  state.fingerprint = 'b'.repeat(64)
  await expect(port.stage(agent, input)).rejects.toThrow('conflict')
  state.fingerprint = 'a'.repeat(64)
  expect(await port.stage(agent, input)).toEqual({ draftId })
  expect(await port.stage(agent, input)).toEqual({ draftId })
})

test('staging and trusted review fail closed across access, session and draft changes', async () => {
  const { state, host, adapter } = fixture()
  state.allowed = false
  await expect(adapter.port.stage(agent, input)).rejects.toThrow('denied')
  state.allowed = true
  const forged = { ...input, confirmed: true }
  await expect(adapter.port.stage(agent, forged)).rejects.toThrow('invalid')
  await adapter.port.stage(agent, input)
  await expect(adapter.requestDecision(agent, draftId)).rejects.toThrow('denied')
  await expect(adapter.requestDecision({ ...user, viewerId: 'other' }, draftId)).rejects.toThrow(
    'denied'
  )
  state.sessionId = 'other'
  await expect(adapter.requestDecision(user, draftId)).rejects.toThrow('denied')
  state.sessionId = 'session'
  state.revision++
  await expect(adapter.requestDecision(user, draftId)).rejects.toThrow('stale')
  state.revision--
  host.decide = async ({ requestId }) => {
    state.allowed = false
    return { requestId, choice: 'approve' }
  }
  await expect(adapter.requestDecision(user, draftId)).rejects.toThrow('denied')
  expect(state.confirmations).toEqual([])
  expect(state.head).toBe(0)
})

test.each(['stale', 'conflict'])(
  '%s cannot reuse consent when the identical preview returns',
  async (failure) => {
    const { state, host, adapter, reopen } = fixture()
    await adapter.port.stage(agent, input)
    state.failure = failure
    await expect(adapter.requestDecision(user, draftId)).rejects.toThrow(failure)
    const first = state.confirmations[0]
    state.failure = ''
    const next = reopen()
    await expect(next.recover(user, draftId)).rejects.toThrow('denied')
    const decide = host.decide
    host.decide = async () => ({ requestId: first, choice: 'approve' })
    await expect(next.requestDecision(user, draftId)).rejects.toThrow('denied')
    expect(state.head).toBe(0)
    host.decide = decide
    expect(await next.requestDecision(user, draftId)).toEqual({
      status: 'committed',
      committedRevision: 1,
      headRevision: 1
    })
    expect(state.confirmations).toHaveLength(2)
    expect(state.confirmations[1]).not.toBe(first)
  }
)

test('an older outstanding decision cannot override a newer denial', async () => {
  const { state, host, adapter } = fixture()
  await adapter.port.stage(agent, input)
  let approve = () => {}
  host.decide = ({ requestId }) =>
    new Promise((resolve) => {
      approve = () => resolve({ requestId, choice: 'approve' })
    })
  const delayed = adapter.requestDecision(user, draftId)
  host.decide = async ({ requestId }) => ({ requestId, choice: 'decline' })
  expect(await adapter.requestDecision(user, draftId)).toEqual({ status: 'declined' })
  approve()
  await expect(delayed).rejects.toThrow('stale')
  expect(state.confirmations).toEqual([])
  expect(state.head).toBe(0)
})

test.each(['lost-confirm', 'mixed-confirm', 'lost-apply'])(
  '%s recovers under the original user without reconfirming or replaying an old head',
  async (failure) => {
    const { state, adapter, reopen } = fixture()
    await adapter.port.stage(agent, input)
    state.failure = failure
    await expect(adapter.requestDecision(user, draftId)).rejects.toThrow('unavailable')
    const recovered = reopen()
    state.failure = ''
    await expect(recovered.requestDecision(user, draftId)).rejects.toThrow('conflict')
    await expect(recovered.recover({ ...user, callerKey: 'different' }, draftId)).rejects.toThrow(
      'denied'
    )
    state.allowed = false
    await expect(recovered.recover(user, draftId)).rejects.toThrow('denied')
    state.allowed = true
    expect(await recovered.recover(user, draftId)).toEqual({
      committedRevision: 1,
      headRevision: 1
    })
    state.failure = 'wrong-head'
    await expect(recovered.recover(user, draftId)).rejects.toThrow('conflict')
    state.head = 3
    const replay = reopen()
    expect(await replay.port.stage(agent, input)).toEqual({ draftId })
    expect(await replay.recover(user, draftId)).toEqual({ committedRevision: 1, headRevision: 3 })
    expect(state.head).toBe(3)
    expect(state.confirmations).toHaveLength(1)
  }
)

test.each(['lost-confirm', 'lost-apply'])(
  '%s stays pending when an independent definition shares its references',
  async (failure) => {
    const f = fixture()
    await f.adapter.port.stage(agent, input)
    f.state.failure = failure
    await expect(f.adapter.requestDecision(user, draftId)).rejects.toThrow('unavailable')
    const creator = f.host.authenticate(agent)
    const reviewer = f.host.authenticate(user)
    if (!creator || !reviewer) {
      throw new Error('missing fixture')
    }
    const read = () => new KnowledgeReceipts(f.store).read(reviewer, draftId)
    const original = read()
    expect(original.current?.state).toBe('pending')
    const source = {
      sourceId: 'catalog',
      objectId: 'world',
      revision: 'one',
      representation: 'data',
      digest: 'b'.repeat(64)
    }
    const retained = createKnowledgeResolution(f.store, {
      canRetain: () => true,
      canUse: () => true
    })
    const { vaultId, worldRef, lensRef } = input
    retained.remember(
      creator,
      { vaultId, worldRef, lensRef },
      {
        world: source,
        lens: { ...source, objectId: 'lens' },
        document: { settings: 'off', pins: [] }
      }
    )
    expect(retained.recover({ identity: reviewer, binding: original.link })).toBeUndefined()
    f.state.failure = ''
    const head = f.state.head
    const next = f.reopen()
    await expect(next.recover(user, draftId)).rejects.toThrow('conflict')
    expect(f.state.head).toBe(head)
    expect(read()).toEqual(original)
    expect(f.state.confirmations).toHaveLength(1)
  }
)
