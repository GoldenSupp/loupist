import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationRequestEvidence } from '../../../cli/orchestration/identity/orchestration-compatibility-envelope'
import {
  AGENT_SESSION_RECORD_SCHEMA_VERSION,
  type AgentSessionRecord
} from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { KnowledgeParams, type KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { sealStructuredSessionChild } from '../../runtime/agent-session/environment/structured-session-child-env'
import { revokeSessionCallerToken } from '../../runtime/agent-session/environment/session-caller-tokens'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import {
  needsOrchestrationCallerResolution,
  resolveOrchestrationSessionCaller
} from '../../runtime/rpc/orchestration/callers/orchestration-session-caller'
import { knowledgeHub } from '../knowledge/hub'
import { mount } from '../knowledge/markdown'
import { connect } from '../storage/database'
import type { StorageClient } from '../storage/client'
import { createChatKnowledgeStore } from './chat-knowledge-settings'
import {
  CHAT_KNOWLEDGE_DISABLED_ERROR,
  decideKnowledgeRpcAccess,
  isReadOnlyKnowledgeRequest
} from './knowledge-access-policy'

const tempDirs: string[] = []
afterEach(async () => {
  setStructuredAgentSessionHost(null)
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function sqliteStorageAdapter(
  db: Awaited<ReturnType<typeof connect>>
): Pick<StorageClient, 'read' | 'write'> {
  return {
    async read(row, current) {
      const reply = db.run({ id: 1, op: 'read', ...row }, () => {
        if (!current()) {
          throw new Error('denied')
        }
      })
      return {
        version: reply.row!.version,
        body: reply.row!.body ? Buffer.from(reply.row!.body) : null
      }
    },
    async write(row, expected, body, current) {
      const reply = db.run({ id: 2, op: 'write', ...row, expected, body }, () => {
        if (!current()) {
          throw new Error('denied')
        }
      })
      return { version: reply.row!.version, body }
    }
  }
}

const READ_REQUESTS: KnowledgeRequest[] = [
  { selector: 'id:ws-1', requestId: 'r1', action: 'sources' },
  { selector: 'id:ws-1', requestId: 'r2', action: 'browse' },
  { selector: 'id:ws-1', requestId: 'r3', action: 'search', query: 'NVDA' },
  { selector: 'id:ws-1', requestId: 'r4', action: 'read', ref: 'doc-1' },
  { selector: 'id:ws-1', requestId: 'r5', action: 'cite', ref: 'doc-1' },
  { selector: 'id:ws-1', requestId: 'r6', action: 'world', verb: 'list' },
  { selector: 'id:ws-1', requestId: 'r7', action: 'world', verb: 'search', query: 'HBM' },
  { selector: 'id:ws-1', requestId: 'r8', action: 'world', verb: 'graph', mode: 'neighborhood' },
  { selector: 'id:ws-1', requestId: 'r9', action: 'lens', verb: 'evaluate' }
]

const WRITE_REQUESTS: KnowledgeRequest[] = [
  { selector: 'id:ws-1', requestId: 'w1', action: 'world', verb: 'propose', input: '{}' },
  { selector: 'id:ws-1', requestId: 'w2', action: 'world', verb: 'apply', ref: 'draft-1' },
  { selector: 'id:ws-1', requestId: 'w3', action: 'world', verb: 'withdraw', ref: 'rev-1' },
  { selector: 'id:ws-1', requestId: 'w4', action: 'world', verb: 'extract', input: 'fact' },
  { selector: 'id:ws-1', requestId: 'w5', action: 'ingest', input: 'csv' },
  { selector: 'id:ws-1', requestId: 'w6', action: 'connect', preset: 'obsidian' },
  { selector: 'id:ws-1', requestId: 'w7', action: 'disconnect', source: 'md-1' }
]

describe('2-tier chat Knowledge persistence and RPC enforcement', () => {
  it('persists workspace default + per-session overrides in loupist.sqlite with proper precedence', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'loupist-ck-')))
    tempDirs.push(dir)
    const db1 = await connect(dir)
    try {
      const store1 = createChatKnowledgeStore(sqliteStorageAdapter(db1))
      expect(await store1.getState('ws-1', 's1')).toEqual({
        workspaceDefault: true,
        sessionOverride: null,
        effective: true
      })

      // Session override OFF overrides workspace default ON, while sibling stays ON.
      await store1.setSessionOverride('ws-1', 's1', false)
      expect(await store1.isEnabled('ws-1', 's1')).toBe(false)
      expect(await store1.isEnabled('ws-1', 's2')).toBe(true)

      // Workspace default OFF makes un-overridden s2 false, while explicit override ON wins for s3.
      await store1.setSessionOverride('ws-1', 's3', true)
      await store1.setWorkspaceDefault('ws-1', false, 's3')
      expect(await store1.isEnabled('ws-1', 's1')).toBe(false)
      expect(await store1.isEnabled('ws-1', 's2')).toBe(false)
      expect(await store1.isEnabled('ws-1', 's3')).toBe(true)

      // Clearing s3 override falls back to workspace default (false).
      await store1.setSessionOverride('ws-1', 's3', null)
      expect(await store1.isEnabled('ws-1', 's3')).toBe(false)
    } finally {
      db1.close()
    }

    // Re-open database from disk and verify state survived restart.
    const db2 = await connect(dir)
    try {
      const store2 = createChatKnowledgeStore(sqliteStorageAdapter(db2))
      expect(await store2.getState('ws-1', 's1')).toEqual({
        workspaceDefault: false,
        sessionOverride: false,
        effective: false
      })
      expect(await store2.getState('ws-1', 's3')).toEqual({
        workspaceDefault: false,
        sessionOverride: null,
        effective: false
      })
    } finally {
      db2.close()
    }
  })

  it('blocks all Knowledge reads & writes when session Knowledge is OFF, even with workspace CLI grant', () => {
    for (const request of [...READ_REQUESTS, ...WRITE_REQUESTS]) {
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId: 'sess-off',
          sessionAuthenticated: true,
          sessionKnowledgeEnabled: false,
          request
        })
      ).toEqual({ allowed: false, error: CHAT_KNOWLEDGE_DISABLED_ERROR })
    }
  })

  it('allows read-only Knowledge queries for authenticated live chat sessions without workspace CLI grant while gating writes, spoofed IDs & external callers', () => {
    for (const request of READ_REQUESTS) {
      expect(isReadOnlyKnowledgeRequest(request)).toBe(true)
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: 'sess-on',
          sessionAuthenticated: true,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: true, mode: 'session-read-only' })

      // Unauthenticated/sleeping/spoofed session without valid host launch credential cannot bypass grant.
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: 'sess-sleeping',
          sessionAuthenticated: false,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: false, error: 'approval_required' })

      // External non-session CLI strictly requires workspace grant.
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: undefined,
          sessionAuthenticated: false,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: false, error: 'approval_required' })

      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId: undefined,
          sessionAuthenticated: false,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: true, mode: 'granted' })
    }

    // Mutations remain strictly gated behind workspace grant / approval even when Knowledge is ON.
    for (const request of WRITE_REQUESTS) {
      expect(isReadOnlyKnowledgeRequest(request)).toBe(false)
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: 'sess-on',
          sessionAuthenticated: true,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: false, error: 'approval_required' })

      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId: 'sess-on',
          sessionAuthenticated: true,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: true, mode: 'granted' })

      expect(
        decideKnowledgeRpcAccess({
          isDesktop: true,
          hasWorkspaceGrant: false,
          sessionId: undefined,
          sessionAuthenticated: false,
          sessionKnowledgeEnabled: false,
          request
        })
      ).toEqual({ allowed: true, mode: 'desktop' })
    }
  })

  it('binds grant-free access to host-issued launch credentials end-to-end and rejects spoofed/missing session claims', async () => {
    const SESSION_ON = '11111111-1111-4111-8111-111111111111'
    const SPAWN_TOKEN = 'spawn-live-1'
    const record: AgentSessionRecord = {
      schemaVersion: AGENT_SESSION_RECORD_SCHEMA_VERSION,
      sessionId: SESSION_ON,
      location: {
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        wslDistro: null,
        workspaceId: 'ws-1',
        workspaceKind: 'git-worktree'
      },
      provider: 'claude',
      providerHandleChain: [],
      accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/tmp/home' },
      lease: {
        sessionId: SESSION_ON,
        runtimeKind: 'native',
        runtimeFence: 1,
        handoffStage: null,
        provenHandleLinkId: null,
        ownerProcess: {
          hostId: LOCAL_EXECUTION_HOST_ID,
          pid: 4242,
          processStartTimeMs: 1_000,
          spawnToken: SPAWN_TOKEN
        },
        reservedSpawnToken: null,
        leaseDeadlineAt: 0,
        lastRenewedAt: 0,
        handoffOperationId: null,
        claimKeyId: 'k1',
        claimStatus: 'live',
        unreconciled: false,
        deathEvidence: null
      },
      createdAt: 1,
      updatedAt: 1
    }
    const db = new OrchestrationDb(':memory:')
    const runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
    const view = agentSessionConversationView(record)
    setStructuredAgentSessionHost(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test installs a partial session host exposing only store lookup methods used by resolveOrchestrationSessionCaller.
      {
        deps: {
          store: {
            getConversation: (id: string) => (id === SESSION_ON ? view : null),
            listConversations: () => [view],
            requireWritableRecord: (id: string) => {
              if (id !== SESSION_ON) {
                throw new Error('missing')
              }
              return record
            }
          }
        }
      } as unknown as Parameters<typeof setStructuredAgentSessionHost>[0]
    )

    try {
      const sealed = sealStructuredSessionChild({
        sessionId: SESSION_ON,
        spawnToken: SPAWN_TOKEN,
        env: {},
        inheritedEnvToDelete: []
      })
      expect(sealed.env.ORCA_AGENT_SESSION_CALLER_TOKEN).toBeTruthy()
      expect(sealed.commandEnv.ORCA_AGENT_SESSION_CALLER_TOKEN).toBe(
        sealed.env.ORCA_AGENT_SESSION_CALLER_TOKEN
      )

      const authEnvelope = new OrchestrationRequestEvidence(sealed.env).envelopeFor(
        'investment.knowledge',
        { remote: false, mutation: false, requestId: undefined }
      )
      const authReq = {
        id: 'req-1',
        authToken: 'local',
        method: 'investment.knowledge',
        params: { selector: 'id:ws-1', requestId: 'r1', action: 'sources' },
        ...authEnvelope
      }
      expect(needsOrchestrationCallerResolution(authReq, undefined)).toBe(true)
      const resolvedAuth = await resolveOrchestrationSessionCaller(
        runtime,
        authReq,
        undefined,
        undefined
      )
      expect(resolvedAuth.caller).toMatchObject({
        sessionId: SESSION_ON,
        launchCredentialVerified: true
      })
      expect(resolvedAuth.request.orchestrationCompatibilityEvidence).toEqual({
        agentSessionId: SESSION_ON
      })
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId:
            resolvedAuth.caller?.kind !== 'peer' ? resolvedAuth.caller?.sessionId : undefined,
          sessionAuthenticated:
            resolvedAuth.caller?.kind !== 'peer' &&
            resolvedAuth.caller?.launchCredentialVerified === true,
          sessionKnowledgeEnabled: true,
          request: READ_REQUESTS[0]!
        })
      ).toEqual({ allowed: true, mode: 'session-read-only' })
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId:
            resolvedAuth.caller?.kind !== 'peer' ? resolvedAuth.caller?.sessionId : undefined,
          sessionAuthenticated:
            resolvedAuth.caller?.kind !== 'peer' &&
            resolvedAuth.caller?.launchCredentialVerified === true,
          sessionKnowledgeEnabled: false,
          request: READ_REQUESTS[0]!
        })
      ).toEqual({ allowed: false, error: CHAT_KNOWLEDGE_DISABLED_ERROR })

      // Spoofed local CLI holding ONLY the public ORCA_AGENT_SESSION_ID (no token / wrong token).
      for (const fakeEnv of [
        { ORCA_AGENT_SESSION_ID: SESSION_ON, ORCA_STRUCTURED_SESSION: '1' },
        {
          ORCA_AGENT_SESSION_ID: SESSION_ON,
          ORCA_AGENT_SESSION_CALLER_TOKEN: 'wrong-token',
          ORCA_STRUCTURED_SESSION: '1'
        }
      ]) {
        const spoofEnvelope = new OrchestrationRequestEvidence(fakeEnv).envelopeFor(
          'investment.knowledge',
          { remote: false, mutation: false, requestId: undefined }
        )
        const resolvedSpoof = await resolveOrchestrationSessionCaller(
          runtime,
          { id: 'req-spoof', authToken: 'local', method: 'investment.knowledge', ...spoofEnvelope },
          undefined,
          undefined
        )
        expect(
          resolvedSpoof.caller?.kind !== 'peer' && resolvedSpoof.caller?.launchCredentialVerified
        ).toBeUndefined()
        expect(
          decideKnowledgeRpcAccess({
            isDesktop: false,
            hasWorkspaceGrant: false,
            sessionId:
              resolvedSpoof.caller?.kind !== 'peer' ? resolvedSpoof.caller?.sessionId : undefined,
            sessionAuthenticated:
              resolvedSpoof.caller?.kind !== 'peer' &&
              resolvedSpoof.caller?.launchCredentialVerified === true,
            sessionKnowledgeEnabled: true,
            request: READ_REQUESTS[0]!
          })
        ).toEqual({ allowed: false, error: 'approval_required' })
      }

      // Structured session missing ORCA_AGENT_SESSION_ID cannot downgrade to an external granted caller.
      const brokenEnvelope = new OrchestrationRequestEvidence({
        ORCA_STRUCTURED_SESSION: '1'
      }).envelopeFor('investment.knowledge', {
        remote: false,
        mutation: false,
        requestId: undefined
      })
      const brokenReq = {
        id: 'req-broken',
        authToken: 'local',
        method: 'investment.knowledge',
        ...brokenEnvelope
      }
      expect(needsOrchestrationCallerResolution(brokenReq, undefined)).toBe(true)
      await expect(
        resolveOrchestrationSessionCaller(runtime, brokenReq, undefined, undefined)
      ).rejects.toThrow(/could not be identified/i)

      revokeSessionCallerToken(SESSION_ON, SPAWN_TOKEN)
    } finally {
      db.close()
    }
  })

  it('refuses unavailable Markdown mounts on read-only browse/read/search without disconnecting stored mounts', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'loupist-hub-')))
    const mdDir = join(dir, 'notes')
    tempDirs.push(dir)
    await mkdir(mdDir, { recursive: true })
    await writeFile(join(mdDir, 'memo.md'), '# Note\nHBM3E\n', 'utf8')

    const db = await connect(dir)
    const storage = sqliteStorageAdapter(db)
    const mountRecord = await mount(mdDir)
    await storage.write(
      { family: 'sources', scope: 'scope-1' },
      0,
      Buffer.from(JSON.stringify([mountRecord])),
      () => true
    )

    const hub = knowledgeHub(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test passes SQLite adapter implementing read/write used by knowledgeHub for sources/mount checks.
      storage as unknown as StorageClient,
      'scope-1',
      'ws-1',
      () => {},
      'chart-1'
    )
    const ports = {
      process: async () => {
        throw new Error('unexpected')
      },
      list: async () => [],
      world: async () => 'ready' as const,
      setup: async () => ({ status: 'ok' }),
      builtin: async () => []
    }
    try {
      await expect(
        hub.run(
          KnowledgeParams.parse({ selector: 'id:ws-1', requestId: 's1', action: 'sources' }),
          () => true,
          new AbortController().signal,
          ports
        )
      ).resolves.toMatchObject({
        sources: expect.arrayContaining([expect.objectContaining({ id: mountRecord.id })])
      })

      // Remove mounted directory while read-only request runs -> refuses, leaving stored mount intact.
      await rm(mdDir, { recursive: true, force: true })
      await expect(
        hub.run(
          KnowledgeParams.parse({
            selector: 'id:ws-1',
            requestId: 'b1',
            action: 'browse',
            source: mountRecord.id
          }),
          () => true,
          new AbortController().signal,
          ports
        )
      ).rejects.toThrow('note_unavailable')

      const persisted = await storage.read({ family: 'sources', scope: 'scope-1' }, () => true)
      expect(JSON.parse(Buffer.from(persisted.body!).toString('utf8'))).toHaveLength(1)
      await expect(
        hub.run(
          KnowledgeParams.parse({ selector: 'id:ws-1', requestId: 's2', action: 'sources' }),
          () => true,
          new AbortController().signal,
          ports
        )
      ).resolves.toMatchObject({
        sources: expect.arrayContaining([expect.objectContaining({ id: mountRecord.id })])
      })
    } finally {
      db.close()
    }
  })

  it('preserves explicit OFF overrides beyond 500 entries and fails closed on corrupt stored records', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'loupist-ck-off-')))
    tempDirs.push(dir)
    const db = await connect(dir)
    const storage = sqliteStorageAdapter(db)
    try {
      const retained = new Set<string>(['off-oldest'])
      const store = createChatKnowledgeStore(storage, {
        isSessionRetained: (id) => retained.has(id)
      })
      await store.setSessionOverride('ws-1', 'off-oldest', false)
      for (let i = 1; i <= 505; i++) {
        const id = `on-${i}`
        retained.add(id)
        await store.setSessionOverride('ws-1', id, true)
      }
      store.invalidate('ws-1')
      // Explicit OFF override survives even when workspace has > 500 retained sessions.
      expect(await store.isEnabled('ws-1', 'off-oldest')).toBe(false)

      // Corrupt or malformed stored payloads fail closed (OFF), unlike missing rows (default ON).
      for (const badBody of [
        Buffer.from('{not-json', 'utf8'),
        Buffer.from('{"defaultEnabled":"yes"}', 'utf8'),
        Buffer.alloc(0)
      ]) {
        const { version } = await storage.read(
          { family: 'chat_knowledge', scope: 'ws-corrupt' },
          () => true
        )
        await storage.write(
          { family: 'chat_knowledge', scope: 'ws-corrupt' },
          version,
          badBody,
          () => true
        )
        const freshStore = createChatKnowledgeStore(storage)
        expect(await freshStore.getState('ws-corrupt', 'any-chat')).toEqual({
          workspaceDefault: false,
          sessionOverride: null,
          effective: false
        })
      }
    } finally {
      db.close()
    }
  })
})
