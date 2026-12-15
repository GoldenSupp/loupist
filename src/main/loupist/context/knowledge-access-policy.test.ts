import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const registeredIpcHandlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      registeredIpcHandlers.set(channel, listener)
    },
    removeHandler: (channel: string) => {
      registeredIpcHandlers.delete(channel)
    }
  },
  dialog: {}
}))

import { OrchestrationRequestEvidence } from '../../../cli/orchestration/identity/orchestration-compatibility-envelope'
import {
  AGENT_SESSION_RECORD_SCHEMA_VERSION,
  type AgentSessionRecord
} from '../../../shared/agent-session/lifecycle/agent-session-record'
import { hasAppEnvironment, setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { agentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import { KnowledgeParams, type KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { sealStructuredSessionChild } from '../../runtime/agent-session/environment/structured-session-child-env'
import { revokeSessionCallerToken } from '../../runtime/agent-session/environment/session-caller-tokens'
import { publishHostDescriptor } from '../../runtime/hosts/platform-probe/host-descriptor'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import {
  needsOrchestrationCallerResolution,
  resolveOrchestrationSessionCaller
} from '../../runtime/rpc/orchestration/callers/orchestration-session-caller'
import { bindChatKnowledge, type ChatKnowledgeRoom } from '../desktop-chat-knowledge'
import { knowledgeHub } from '../knowledge/hub'
import { mount } from '../knowledge/markdown'
import { connect } from '../storage/database'
import type { StorageClient } from '../storage/client'
import { type Access, workspaceAccess } from '../workspace-access'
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
    const s1 = 'session-test-01'
    const s2 = 'session-test-02'
    const s3 = 'session-test-03'
    try {
      const store1 = createChatKnowledgeStore(sqliteStorageAdapter(db1))
      expect(await store1.getState('ws-1', s1)).toEqual({
        workspaceDefault: true,
        sessionOverride: null,
        effective: true
      })

      // Session override OFF overrides workspace default ON, while sibling stays ON.
      await store1.setSessionOverride('ws-1', s1, false)
      expect(await store1.isEnabled('ws-1', s1)).toBe(false)
      expect(await store1.isEnabled('ws-1', s2)).toBe(true)

      // Workspace default OFF makes un-overridden s2 false, while explicit override ON wins for s3.
      await store1.setSessionOverride('ws-1', s3, true)
      await store1.setWorkspaceDefault('ws-1', false, s3)
      expect(await store1.isEnabled('ws-1', s1)).toBe(false)
      expect(await store1.isEnabled('ws-1', s2)).toBe(false)
      expect(await store1.isEnabled('ws-1', s3)).toBe(true)

      // Clearing s3 override falls back to workspace default (false).
      await store1.setSessionOverride('ws-1', s3, null)
      expect(await store1.isEnabled('ws-1', s3)).toBe(false)
    } finally {
      db1.close()
    }

    // Re-open database from disk and verify state survived restart.
    const db2 = await connect(dir)
    try {
      const store2 = createChatKnowledgeStore(sqliteStorageAdapter(db2))
      expect(await store2.getState('ws-1', s1)).toEqual({
        workspaceDefault: false,
        sessionOverride: false,
        effective: false
      })
      expect(await store2.getState('ws-1', s3)).toEqual({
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

      // Unauthenticated/sleeping/spoofed session without valid launch credential is rejected before grants.
      for (const hasGrant of [false, true]) {
        expect(
          decideKnowledgeRpcAccess({
            isDesktop: false,
            hasWorkspaceGrant: hasGrant,
            sessionId: 'sess-sleeping',
            sessionAuthenticated: false,
            sessionKnowledgeEnabled: true,
            request
          })
        ).toEqual({ allowed: false, error: 'denied' })
      }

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

  it('binds grant-free access to host-issued launch credentials and fails closed on turnover or mismatch', async () => {
    const SESSION_ON = '11111111-1111-4111-8111-111111111111'
    const SESSION_OFF = '22222222-2222-4222-8222-222222222222'
    const SPAWN_TOKEN = 'spawn-live-1'
    const SPAWN_OFF = 'spawn-off-1'
    const makeLiveRecord = (
      sessionId: string,
      spawnToken: string,
      runtimeFence: number
    ): AgentSessionRecord => ({
      schemaVersion: AGENT_SESSION_RECORD_SCHEMA_VERSION,
      sessionId,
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
        sessionId,
        runtimeKind: 'native',
        runtimeFence,
        handoffStage: null,
        provenHandleLinkId: null,
        ownerProcess: {
          hostId: LOCAL_EXECUTION_HOST_ID,
          pid: 4242,
          processStartTimeMs: 1_000,
          spawnToken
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
    })
    let liveOnRecord = makeLiveRecord(SESSION_ON, SPAWN_TOKEN, 1)
    const offRecord = makeLiveRecord(SESSION_OFF, SPAWN_OFF, 1)
    const db = new OrchestrationDb(':memory:')
    const runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
    const folderWorkspace: FolderWorkspace = {
      id: 'folder-1',
      projectGroupId: 'group-1',
      name: 'ws-folder',
      folderPath: '/tmp/ws',
      connectionId: null,
      executionHostId: LOCAL_EXECUTION_HOST_ID,
      linkedTask: null,
      comment: '',
      isArchived: false,
      isUnread: false,
      isPinned: false,
      sortOrder: 0,
      lastActivityAt: 1,
      createdAt: 1,
      updatedAt: 1
    }
    vi.spyOn(runtime, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue({
      id: 'ws-1',
      path: '/tmp/ws',
      connectionId: null,
      repo: null,
      folderWorkspace
    })
    vi.spyOn(runtime, 'chatTabPersonOf').mockReturnValue('owner')
    vi.spyOn(runtime, 'teammateChatTabSessionIds').mockReturnValue(new Set())
    publishHostDescriptor(runtime.getRuntimeId(), { installationId: 'install-test-1' })
    if (!hasAppEnvironment()) {
      setAppEnvironment({
        getPath: () => '/tmp/loupist-test-userdata',
        getAppPath: () => '/tmp',
        getVersion: () => '0.0.0',
        isPackaged: () => false,
        onWillQuit: () => {},
        exit: () => {},
        getAppMetrics: () => []
      })
    }
    const getRecord = (id: string) =>
      id === SESSION_ON ? liveOnRecord : id === SESSION_OFF ? offRecord : null
    setStructuredAgentSessionHost(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test installs a partial session host exposing only store lookup methods used by resolveOrchestrationSessionCaller and workspaceAccess.
      {
        deps: {
          store: {
            getConversation: (id: string) => {
              const rec = getRecord(id)
              return rec ? agentSessionConversationView(rec) : null
            },
            listConversations: () => [
              agentSessionConversationView(liveOnRecord),
              agentSessionConversationView(offRecord)
            ],
            requireWritableRecord: (id: string) => {
              const rec = getRecord(id)
              if (!rec) {
                throw new Error('missing')
              }
              return rec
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
      const sealedOff = sealStructuredSessionChild({
        sessionId: SESSION_OFF,
        spawnToken: SPAWN_OFF,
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
        verifiedLaunch: { spawnToken: SPAWN_TOKEN, fence: 1 }
      })
      expect(resolvedAuth.request.orchestrationCompatibilityEvidence).toEqual({
        agentSessionId: SESSION_ON
      })
      const authSessionId =
        resolvedAuth.caller?.kind !== 'peer' ? resolvedAuth.caller?.sessionId : undefined
      const hasVerifiedLaunch =
        resolvedAuth.caller?.kind !== 'peer' && Boolean(resolvedAuth.caller?.verifiedLaunch)
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: authSessionId,
          sessionAuthenticated: hasVerifiedLaunch,
          sessionKnowledgeEnabled: true,
          request: READ_REQUESTS[0]!
        })
      ).toEqual({ allowed: true, mode: 'session-read-only' })
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId: authSessionId,
          sessionAuthenticated: hasVerifiedLaunch,
          sessionKnowledgeEnabled: false,
          request: READ_REQUESTS[0]!
        })
      ).toEqual({ allowed: false, error: CHAT_KNOWLEDGE_DISABLED_ERROR })

      // Incomplete or mismatched chat credentials reject BEFORE any workspace grant can apply.
      for (const fakeEnv of [
        { ORCA_AGENT_SESSION_ID: SESSION_ON, ORCA_STRUCTURED_SESSION: '1' },
        {
          ORCA_AGENT_SESSION_ID: SESSION_ON,
          ORCA_AGENT_SESSION_CALLER_TOKEN: 'wrong-token',
          ORCA_STRUCTURED_SESSION: '1'
        },
        {
          ORCA_AGENT_SESSION_ID: SESSION_ON,
          ORCA_AGENT_SESSION_CALLER_TOKEN: sealedOff.env.ORCA_AGENT_SESSION_CALLER_TOKEN
        },
        {
          ORCA_AGENT_SESSION_ID: SESSION_ON,
          ORCA_AGENT_SESSION_CALLER_TOKEN: sealedOff.env.ORCA_AGENT_SESSION_CALLER_TOKEN,
          ORCA_STRUCTURED_SESSION: '1'
        }
      ]) {
        const spoofEnvelope = new OrchestrationRequestEvidence(fakeEnv).envelopeFor(
          'investment.knowledge',
          { remote: false, mutation: false, requestId: undefined }
        )
        const spoofReq = {
          id: 'req-spoof',
          authToken: 'local',
          method: 'investment.knowledge',
          ...spoofEnvelope
        }
        expect(needsOrchestrationCallerResolution(spoofReq, undefined)).toBe(true)
        await expect(
          resolveOrchestrationSessionCaller(runtime, spoofReq, undefined, undefined)
        ).rejects.toThrow(/launch credential could not be verified/i)
      }

      // Orphan launch credential, spawn token, or structured marker missing session ID rejects before grants.
      for (const missingIdEnv of [
        { ORCA_STRUCTURED_SESSION: '1' },
        { ORCA_AGENT_SESSION_SPAWN_TOKEN: SPAWN_OFF },
        { ORCA_AGENT_SESSION_CALLER_TOKEN: sealedOff.env.ORCA_AGENT_SESSION_CALLER_TOKEN }
      ]) {
        const brokenEnvelope = new OrchestrationRequestEvidence(missingIdEnv).envelopeFor(
          'investment.knowledge',
          { remote: false, mutation: false, requestId: undefined }
        )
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
      }

      // P1-2: workspaceAccess binds exact (spawnToken, fence) through dispatch and fails closed on turnover.
      const rawState = {
        activeOrcaProfile: {
          profile: { id: 'prof-1', createdAt: 1 },
          profileDirectory: '/tmp/loupist-prof'
        },
        core: { runtime },
        store: {
          getFolderWorkspace: (id: string) => (id === 'folder-1' ? folderWorkspace : undefined)
        }
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test passes minimal mainProcessState subset needed by workspaceAccess and resolveWatchOwner.
      const fakeState = rawState as unknown as Parameters<typeof workspaceAccess>[0]
      const rawCtx = {
        runtime,
        caller: { kind: 'local-cli' },
        orchestrationCaller: resolvedAuth.caller
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test constructs a minimal RpcContext holding the resolved session caller.
      const fakeCtx = rawCtx as unknown as NonNullable<Parameters<typeof workspaceAccess>[3]>

      const access = await workspaceAccess(fakeState, 'id:ws-1', () => true, fakeCtx)
      expect(access.current()).toBe(true)
      expect(access.sessionAuthenticated()).toBe(true)

      // Launch turns over to a new spawn token & fence before/during dispatch -> existing handle fails closed.
      liveOnRecord = makeLiveRecord(SESSION_ON, 'spawn-live-2', 2)
      expect(access.current()).toBe(false)
      expect(access.sessionAuthenticated()).toBe(false)
      // Stale verified caller cannot re-enter workspaceAccess either.
      await expect(workspaceAccess(fakeState, 'id:ws-1', () => true, fakeCtx)).rejects.toThrow(
        'denied'
      )

      // Restore launch 1 temporarily and verify room initialization when rooms map starts empty, then revoke.
      liveOnRecord = makeLiveRecord(SESSION_ON, SPAWN_TOKEN, 1)
      const accessBeforeRevoke = await workspaceAccess(fakeState, 'id:ws-1', () => true, fakeCtx)
      expect(accessBeforeRevoke.sessionAuthenticated()).toBe(true)

      const roomDbDir = await realpath(await mkdtemp(join(tmpdir(), 'loupist-room-init-')))
      tempDirs.push(roomDbDir)
      const roomDb = await connect(roomDbDir)
      const roomStorage = sqliteStorageAdapter(roomDb)
      const rooms = new Map<string, ChatKnowledgeRoom>()
      const createdAccesses: Access[] = []
      const roomLifetime = new AbortController()
      const chatKnowledge = bindChatKnowledge({
        state: fakeState,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test passes minimal SQLite storage adapter implementing read/write.
        storage: roomStorage as unknown as StorageClient,
        current: () => true,
        signal: () => roomLifetime.signal,
        rooms,
        trusted: () => true,
        createRoom: (roomAccess) => {
          createdAccesses.push(roomAccess)
          return {
            current: roomAccess.current,
            hasGrant: () => false,
            close: () => {},
            dispatch: async (_req, callerAccess, _ctx, sessionReadOnly) => ({
              sources: ['ok-source'],
              sessionReadOnly,
              callerSession: callerAccess.session,
              roomSession: roomAccess.session
            })
          }
        }
      })
      try {
        // First valid ON chat read initializes room from empty state without tripping RPC session claim check.
        const firstRead = await runWithActiveRpcCaller(
          { kind: 'local-cli' },
          () => chatKnowledge.dispatchRpc(READ_REQUESTS[0]!, fakeCtx),
          SESSION_ON
        )
        expect(firstRead).toEqual({
          sources: ['ok-source'],
          sessionReadOnly: true,
          callerSession: SESSION_ON,
          roomSession: undefined
        })
        expect(rooms.size).toBe(1)
        expect(createdAccesses[0]?.session).toBeUndefined()

        // Spoofed/missing-caller call from empty rooms stays denied without creating a room.
        rooms.clear()
        const rawUnauthedCtx = { runtime, caller: { kind: 'local-cli' } }
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test omits orchestrationCaller to verify denial on active RPC claim.
        const unauthedCtx = rawUnauthedCtx as unknown as NonNullable<
          Parameters<typeof workspaceAccess>[3]
        >
        await expect(
          runWithActiveRpcCaller(
            { kind: 'local-cli' },
            () => chatKnowledge.dispatchRpc(READ_REQUESTS[0]!, unauthedCtx),
            SESSION_ON
          )
        ).rejects.toThrow('denied')
        expect(rooms.size).toBe(0)

        // OFF chat toggled via loupist:chatKnowledge from empty rooms throws disabled error without creating a room.
        const offEnvelope = new OrchestrationRequestEvidence(sealedOff.env).envelopeFor(
          'investment.knowledge',
          { remote: false, mutation: false, requestId: undefined }
        )
        const resolvedOff = await resolveOrchestrationSessionCaller(
          runtime,
          { id: 'req-off', authToken: 'local', method: 'investment.knowledge', ...offEnvelope },
          undefined,
          undefined
        )
        const toggleHandler = registeredIpcHandlers.get('loupist:chatKnowledge')
        expect(toggleHandler).toBeDefined()
        await toggleHandler!(
          {},
          {
            selector: 'id:ws-1',
            action: 'setSessionOverride',
            sessionId: SESSION_OFF,
            enabled: false
          }
        )
        const rawOffCtx = {
          runtime,
          caller: { kind: 'local-cli' },
          orchestrationCaller: resolvedOff.caller
        }
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test passes resolved OFF session caller to dispatchRpc.
        const offCtx = rawOffCtx as unknown as NonNullable<Parameters<typeof workspaceAccess>[3]>
        await expect(
          runWithActiveRpcCaller(
            { kind: 'local-cli' },
            () => chatKnowledge.dispatchRpc(READ_REQUESTS[0]!, offCtx),
            SESSION_OFF
          )
        ).rejects.toThrow(CHAT_KNOWLEDGE_DISABLED_ERROR)
        expect(rooms.size).toBe(0)
      } finally {
        chatKnowledge.dispose()
        roomLifetime.abort()
        roomDb.close()
      }

      revokeSessionCallerToken(SESSION_ON, SPAWN_TOKEN)
      expect(accessBeforeRevoke.current()).toBe(false)
      expect(accessBeforeRevoke.sessionAuthenticated()).toBe(false)
      revokeSessionCallerToken(SESSION_OFF, SPAWN_OFF)
    } finally {
      publishHostDescriptor(runtime.getRuntimeId(), null)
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

  it('preserves explicit OFF overrides beyond 500 entries and fails closed on corrupt/invalid-UTF-8 stored records', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'loupist-ck-off-')))
    tempDirs.push(dir)
    const db = await connect(dir)
    const storage = sqliteStorageAdapter(db)
    const offOldest = 'session-off-oldest'
    const anyChat = 'session-any-chat'
    try {
      const retained = new Set<string>([offOldest])
      const store = createChatKnowledgeStore(storage, {
        isSessionRetained: (id) => retained.has(id)
      })
      await store.setSessionOverride('ws-1', offOldest, false)
      for (let i = 1; i <= 505; i++) {
        const id = `session-on-${i}`
        retained.add(id)
        await store.setSessionOverride('ws-1', id, true)
      }
      store.invalidate('ws-1')
      // Explicit OFF override survives even when workspace has > 500 retained sessions.
      expect(await store.isEnabled('ws-1', offOldest)).toBe(false)

      // P1-5: Invalid UTF-8 byte in a stored OFF session key fails closed rather than restoring ON default.
      const offSessionKey = '11111111-1111-4111-8111-111111111111'
      await store.setSessionOverride('ws-utf8', offSessionKey, false)
      const currentRow = await storage.read(
        { family: 'chat_knowledge', scope: 'ws-utf8' },
        () => true
      )
      const goodBytes = Buffer.from(currentRow.body!)
      const offset = goodBytes.indexOf('1111')
      expect(offset).toBeGreaterThan(-1)
      const badUtf8 = Buffer.from(goodBytes)
      badUtf8[offset] = 0xff
      await storage.write(
        { family: 'chat_knowledge', scope: 'ws-utf8' },
        currentRow.version,
        badUtf8,
        () => true
      )
      const utf8Reloaded = createChatKnowledgeStore(storage)
      expect(await utf8Reloaded.getState('ws-utf8', offSessionKey)).toEqual({
        workspaceDefault: false,
        sessionOverride: null,
        effective: false
      })

      // Invalid/malformed session keys and payloads also fail closed (OFF), and invalid writes reject.
      await expect(store.setSessionOverride('ws-1', 'bad key', false)).rejects.toThrow(
        'invalid_session_id'
      )
      for (const badBody of [
        Buffer.from('{not-json', 'utf8'),
        Buffer.from('{"defaultEnabled":"yes"}', 'utf8'),
        Buffer.from('{"defaultEnabled":true,"sessions":{"bad key":false}}', 'utf8'),
        Buffer.from('{"defaultEnabled":true,"sessions":{"__proto__":false}}', 'utf8'),
        Buffer.from('{"defaultEnabled":true,"sessions":{"s1":false}}', 'utf8'),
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
        expect(await freshStore.getState('ws-corrupt', anyChat)).toEqual({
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
