import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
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
          sessionLive: true,
          sessionKnowledgeEnabled: false,
          request
        })
      ).toEqual({ allowed: false, error: CHAT_KNOWLEDGE_DISABLED_ERROR })
    }
  })

  it('allows read-only Knowledge queries for live in-app chat sessions without workspace CLI grant while gating writes & external callers', () => {
    for (const request of READ_REQUESTS) {
      expect(isReadOnlyKnowledgeRequest(request)).toBe(true)
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: 'sess-on',
          sessionLive: true,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: true, mode: 'session-read-only' })

      // Sleeping/non-live session cannot bypass grant.
      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: false,
          sessionId: 'sess-sleeping',
          sessionLive: false,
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
          sessionLive: false,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: false, error: 'approval_required' })

      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId: undefined,
          sessionLive: false,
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
          sessionLive: true,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: false, error: 'approval_required' })

      expect(
        decideKnowledgeRpcAccess({
          isDesktop: false,
          hasWorkspaceGrant: true,
          sessionId: 'sess-on',
          sessionLive: true,
          sessionKnowledgeEnabled: true,
          request
        })
      ).toEqual({ allowed: true, mode: 'granted' })

      expect(
        decideKnowledgeRpcAccess({
          isDesktop: true,
          hasWorkspaceGrant: false,
          sessionId: undefined,
          sessionLive: false,
          sessionKnowledgeEnabled: false,
          request
        })
      ).toEqual({ allowed: true, mode: 'desktop' })
    }
  })
})
