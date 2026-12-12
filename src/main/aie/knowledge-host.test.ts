import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { type Decision, type Identity, KnowledgeFailure } from './knowledge-boundary'
import { createProfileKnowledge } from './knowledge-client'
import { createKnowledgeHost, type KnowledgeNative, type KnowledgeProfile } from './knowledge-host'
import type { Answer, DispatchKnowledge, KnowledgeSession, Prompt } from './knowledge-operations'
import { KnowledgeReceipts } from './knowledge-receipts'
import { Receipts } from './receipts'

const agent = {
  hostId: 'local',
  projectId: 'scope',
  workspaceId: 'folder:fixture',
  viewerId: 'viewer',
  callerKey: 'agent'
}
const user = { ...agent, callerKey: 'ui' }
const creator: Identity = {
  principal: agent,
  sessionId: 'session',
  ownerKind: 'project',
  storeWorkspaceId: 'workspace',
  epoch: 'one',
  actor: 'agent'
}
const reviewer: Identity = { ...creator, principal: user, actor: 'user' }
const refs = { vaultId: 'vault', worldRef: 'world', lensRef: 'lens' }
const input = { ...refs, version: 1, base: 0, requestId: 'choose' } as const
const world = {
  sourceId: 'catalog',
  objectId: 'world',
  revision: 'v1',
  representation: 'data',
  digest: 'a'.repeat(64)
}
const document = { settings: 'off' as const, pins: [] }
const choice = { world, lens: { ...world, objectId: 'lens' }, document }
const draftId = 'd'.repeat(64)
const previewHash = 'f'.repeat(64)
const draft = {
  draftId,
  revision: 1,
  base: 0,
  document,
  intent: '',
  questions: [],
  rollbackFrom: null
}
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0)) {
    close()
  }
})

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-host-'))
  const path = join(dir, 'receipts.db')
  let receipts = new Receipts(path)
  cleanup.push(() => {
    receipts.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const state: {
    connected: boolean
    permitted: boolean
    loseApplyReply: boolean
    withdrawAtRelease: boolean
    releaseError: boolean
    priorRestricted: boolean
    edited: boolean
    confirmed: string[]
    held: number
    head: number
    receipt: Decision['receipt']
  } = {
    connected: true,
    permitted: true,
    loseApplyReply: false,
    withdrawAtRelease: false,
    releaseError: false,
    priorRestricted: false,
    edited: false,
    confirmed: [],
    held: 0,
    head: 0,
    receipt: undefined
  }
  const native: KnowledgeNative = {
    stage(actor, request, definition) {
      expect(actor).toEqual(creator)
      expect(request).toEqual({ action: 'stage', ...input })
      expect(definition).toEqual(document)
      return { draftId }
    },
    call(_actor, request) {
      switch (request.action) {
        case 'draft':
          return state.edited ? { ...draft, revision: 2 } : draft
        case 'receipt':
          return state.receipt ?? null
        case 'inspect':
          if (state.priorRestricted) {
            return { revision: state.head, state: 'restricted' }
          }
          return {
            revision: state.head,
            state: { available: state.head === 0 ? { settings: 'blank', pins: [] } : document }
          }
        case 'apply': {
          if (!state.confirmed.includes(request.requestId)) {
            throw new KnowledgeFailure('unconfirmed')
          }
          state.head++
          state.receipt = {
            operation: 'apply',
            requestId: request.requestId,
            draftId,
            draftRevision: 1,
            revision: state.head,
            digest: 'e'.repeat(64)
          }
          if (state.loseApplyReply) {
            throw new Error('lost reply')
          }
          return state.receipt
        }
      }
    },
    preview() {
      state.held++
      return {
        display: {
          draft,
          before: { revision: 0, state: { available: { settings: 'blank', pins: [] } } },
          previewHash
        },
        confirm(actor, approved) {
          expect(actor).toEqual(reviewer)
          expect(approved).toEqual({
            version: 1,
            draftId,
            base: 0,
            requestId: approved.requestId,
            previewHash
          })
          state.confirmed.push(approved.requestId)
          return approved
        },
        release() {
          state.held--
          if (state.releaseError) {
            throw new Error('private diagnostic')
          }
          if (state.withdrawAtRelease) {
            state.permitted = false
          }
        }
      }
    }
  }
  const session: NonNullable<ReturnType<KnowledgeProfile['current']>> = {
    profileId: 'profile',
    identity: creator,
    native,
    permissions: {
      canRetain: () => true,
      canUse: () => state.permitted,
      authorize: () => state.permitted
    },
    consent: async (display) => ({ requestId: display().requestId, choice: 'approve' })
  }
  function open() {
    return createKnowledgeHost({
      profileId: 'profile',
      receipts,
      current: () => (state.connected ? session : undefined)
    })
  }
  const host = open()
  host.remember(refs, choice)
  return {
    host,
    state,
    session,
    reservations: () =>
      receipts.transaction((db) => db.prepare('SELECT count(*) n FROM knowledge_stages').get()?.n),
    decision: () => new KnowledgeReceipts(receipts).read(reviewer, draftId).current,
    async stage() {
      expect(await host.port.stage(agent, input)).toEqual({ draftId })
      session.identity = reviewer
    },
    reopen() {
      receipts.close()
      receipts = new Receipts(path)
      return open()
    }
  }
}

test('withdrawing retention after registration leaves no stage reservation or new offer', async () => {
  const { host, session, stage, decision, reservations } = fixture()
  session.permissions.canRetain = () => false
  await expect(host.port.stage(agent, input)).rejects.toThrow('denied')
  expect(reservations()).toBe(0)
  session.permissions.canRetain = () => true
  await stage()
  session.permissions.canRetain = () => false
  await expect(host.requestDecision(draftId)).rejects.toThrow('denied')
  expect(decision()).toBeUndefined()
})

test('claimed identity cannot replace the live profile, account or native binding', async () => {
  const { host, session, state } = fixture()
  await expect(host.port.stage(user, input)).rejects.toThrow('denied')
  const forged = { ...input, actor: 'user', confirmed: true }
  await expect(host.port.stage(agent, forged)).rejects.toThrow('invalid')
  state.connected = false
  await expect(host.port.stage(agent, input)).rejects.toThrow('denied')
  state.connected = true
  session.profileId = 'other'
  await expect(host.port.stage(agent, input)).rejects.toThrow('denied')
  session.profileId = 'profile'
  const native = session.native
  session.native = undefined
  expect(() => host.remember(refs, choice)).toThrow('unavailable')
  await expect(host.port.stage(agent, input)).rejects.toThrow('unavailable')
  session.native = native
  await expect(host.port.stage(agent, input)).resolves.toEqual({ draftId })
  await expect(host.requestDecision(draftId)).rejects.toThrow('denied')
  session.identity = reviewer
  session.consent = undefined
  await expect(host.recover(draftId)).rejects.toThrow('unavailable')
  await expect(host.requestDecision(draftId)).rejects.toThrow('unavailable')
  expect(state.head).toBe(0)
})

test('a queued review discloses nothing after membership changes', async () => {
  const { host, state, session, stage } = fixture()
  await stage()
  let shown = false
  session.consent = async (display) => {
    await Promise.resolve()
    session.identity = { ...reviewer, sessionId: 'changed' }
    const prompt = display()
    shown = true
    return { requestId: prompt.requestId, choice: 'approve' }
  }
  await expect(host.requestDecision(draftId)).rejects.toThrow('denied')
  expect(shown).toBe(false)
  expect(state.held).toBe(0)
  expect(state.head).toBe(0)
})

test.each(['priorRestricted', 'edited'] as const)(
  'delayed display refuses a changed native projection (%s)',
  async (change) => {
    const { stage, session, state, host } = fixture()
    await stage()
    let shown = false
    session.consent = async (display) => {
      state[change] = true
      const prompt = display()
      shown = true
      return { choice: 'approve', requestId: prompt.requestId }
    }
    await expect(host.requestDecision(draftId)).rejects.toThrow('stale')
    expect(shown).toBe(false)
    expect(state.confirmed).toEqual([])
    expect(state.held).toBe(0)
  }
)

test.each(['generation', 'use'] as const)(
  'presenter cleanup revoking %s withholds a durable decision and its notification',
  async (withdraw) => {
    const { host, session, stage, state, decision } = fixture()
    await stage()
    const auth = new AbortController()
    const lifetime = new AbortController()
    const live: KnowledgeSession = {
      profileId: 'profile',
      identity: reviewer,
      signal: auth.signal,
      permissions: {
        ...session.permissions,
        canRead: () => true,
        canWrite: () => true,
        canRepair: () => true
      },
      consent: {
        ready: async () => {},
        async decide({ requestId }, signal) {
          signal.addEventListener('abort', () => {
            if (withdraw === 'generation') {
              auth.abort()
            } else {
              state.permitted = false
            }
          })
          return { requestId, choice: 'approve' }
        }
      }
    }
    const ready = Promise.withResolvers<() => Prompt>()
    const answer = Promise.withResolvers<Answer>()
    session.consent = (display) => {
      ready.resolve(display)
      return answer.promise
    }
    let pending: ReturnType<typeof host.requestDecision>
    const dispatch: DispatchKnowledge = async (_ticket, turn, _signal, check) => {
      switch (turn.kind) {
        case 'begin':
          session.permissions = {
            ...session.permissions,
            canUse: (request) => check({ kind: 'use', request }),
            authorize: (...args) => check({ kind: 'authorize', args })
          }
          pending = host.requestDecision(draftId)
          await Promise.race([ready.promise, pending])
          return { kind: 'invited' }
        case 'display':
          return { kind: 'display', prompt: (await ready.promise)() }
        case 'answer':
          answer.resolve(turn.answer)
          return { kind: 'decision', value: await pending }
        case 'cancel':
          throw new Error('denied')
      }
    }
    const notifications: number[] = []
    const profile = createProfileKnowledge(
      {
        profileId: live.profileId,
        addonPath: 'fixture.node',
        addonSha256: '0'.repeat(64),
        current: () => live,
        invalidate: (_scope, head) => notifications.push(head)
      },
      lifetime.signal,
      dispatch,
      () => lifetime.signal
    )
    await expect(profile.bind(user).requestDecision(draftId)).rejects.toThrow('denied')
    expect(decision()?.state).toBe('committed')
    expect(state.confirmed).toHaveLength(1)
    expect(state.held).toBe(0)
    expect(notifications).toEqual([])
  }
)

test('cleanup failures do not leak diagnostics or cause duplicate confirmation', async () => {
  const { stage, state, host, reopen } = fixture()
  await stage()
  state.releaseError = true
  await expect(host.requestDecision(draftId)).rejects.toThrow('unavailable')
  expect(await reopen().recover(draftId)).toEqual({ committedRevision: 1, headRevision: 1 })
  expect(state.confirmed).toHaveLength(1)
})

test('the newest offer supersedes a delayed review even if the same draft returns', async () => {
  const { host, state, session, stage } = fixture()
  await stage()
  let resume = () => {}
  const wait = new Promise<void>((resolve) => {
    resume = resolve
  })
  let queued = true
  session.consent = async (display) => {
    if (queued) {
      queued = false
      await wait
      return { requestId: display().requestId, choice: 'approve' }
    }
    return { requestId: display().requestId, choice: 'decline' }
  }
  const first = host.requestDecision(draftId)
  expect(await host.requestDecision(draftId)).toEqual({ status: 'declined' })
  resume()
  await expect(first).rejects.toThrow('stale')
  expect(state.held).toBe(0)
  expect(state.confirmed).toEqual([])
})

test('an old answer or withdrawn permission cannot confirm a retained review', async () => {
  const { host, session, state, stage } = fixture()
  await stage()
  let prior = ''
  session.consent = async (display) => {
    const prompt = display()
    prior = prompt.requestId
    return { requestId: prior, choice: 'decline' }
  }
  await host.requestDecision(draftId)
  session.consent = async (display) => {
    display()
    return { requestId: prior, choice: 'approve' }
  }
  await expect(host.requestDecision(draftId)).rejects.toThrow('denied')
  session.consent = async (display) => {
    const { requestId } = display()
    state.permitted = false
    return { requestId, choice: 'approve' }
  }
  await expect(host.requestDecision(draftId)).rejects.toThrow('denied')
  expect(state.confirmed).toEqual([])
  expect(state.held).toBe(0)
})

test.each(['use', 'retain', 'write'])(
  'a lost Apply reply stays pending across reopen without %s authority',
  async (withdrawn) => {
    const { host, stage, session, state, reopen, decision } = fixture()
    await stage()
    state.loseApplyReply = true
    await expect(host.requestDecision(draftId)).rejects.toThrow('unavailable')
    const pending = decision()
    expect(pending?.state).toBe('pending')
    expect(pending?.receipt).toBeUndefined()
    expect(state.head).toBe(1)

    const initial = session.permissions
    session.permissions = {
      canUse: () => withdrawn !== 'use',
      canRetain: () => withdrawn !== 'retain',
      authorize: (_, action) => withdrawn !== 'write' || action !== 'apply'
    }
    await expect(host.recover(draftId)).rejects.toThrow('denied')
    expect(decision()).toEqual(pending)
    await expect(reopen().recover(draftId)).rejects.toThrow('denied')
    expect(decision()).toEqual(pending)

    session.permissions = initial
    const result = { committedRevision: 1, headRevision: 1 }
    expect(await reopen().recover(draftId)).toEqual(result)
    expect(decision()).toEqual({ ...pending, state: 'committed', receipt: state.receipt })
    session.permissions.canRetain = () => false
    session.permissions.authorize = (_, action) => action !== 'apply'
    expect(await reopen().recover(draftId)).toEqual(result)
    expect(state.head).toBe(1)
    expect(state.confirmed).toHaveLength(1)
  }
)

test('revocation before final delivery withholds the result and preserves the committed receipt', async () => {
  const { host, state, session, stage, reopen } = fixture()
  await stage()
  state.withdrawAtRelease = true
  await expect(host.requestDecision(draftId)).rejects.toThrow('denied')
  expect(state.head).toBe(1)
  expect(state.held).toBe(0)
  const next = reopen()
  await expect(next.recover(draftId)).rejects.toThrow('denied')
  state.permitted = true
  state.head = 2
  const allowed = session.permissions.authorize
  session.permissions.authorize = (_access, action, revision) =>
    !(action === 'deliver' && revision === 2)
  await expect(next.recover(draftId)).rejects.toThrow('denied')
  session.permissions.authorize = allowed
  expect(await next.recover(draftId)).toEqual({ committedRevision: 1, headRevision: 2 })
  expect(state.confirmed).toHaveLength(1)
  expect(state.head).toBe(2)
})
