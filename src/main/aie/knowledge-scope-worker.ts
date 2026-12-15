import { join } from 'node:path'
import Database from '../sqlite/sync-database'
import { requireThat } from './contract'
import { KnowledgeFailure, type Identity } from './knowledge-boundary'
import { pinKnowledgeFile } from './knowledge-files'
import { loadKnowledgeAddon } from './knowledge-addon'
import type { Begin, Permission, Provision } from './knowledge-operations'
import { provisionKnowledgeScope, requireLayout } from './knowledge-provision'
import { parseKnowledgeRecord } from './knowledge-resolution'

export async function checkedStorePath(storePath: () => Promise<string>, provision: Provision) {
  try {
    return await storePath()
  } catch (error) {
    if (error instanceof KnowledgeFailure && error.message === 'setup-required') {
      await loadKnowledgeAddon(provision.addonPath, provision.addonSha256)
    }
    throw error
  }
}

export async function prepareScope(
  directory: string,
  provision: Provision,
  begin: Begin,
  allowed: (permission: Permission) => boolean,
  live: () => boolean,
  close: () => void
) {
  const { operation, identity: actor } = begin
  let approved: () => boolean
  if (
    operation.kind === 'author' &&
    operation.value.purpose === 'editor' &&
    operation.value.initialize
  ) {
    const { scope, edit, structured, review } = operation.value
    requireThat(
      !edit &&
        !structured &&
        !review &&
        actor.actor === 'user' &&
        actor.ownerKind === 'project' &&
        scope.view === 'world' &&
        scope.kind === 'project' &&
        scope.owner === JSON.stringify(['project', actor.principal.projectId]) &&
        scope.sessionId === actor.sessionId &&
        scope.workspace === actor.principal.workspaceId &&
        scope.viewer === JSON.stringify([provision.profileId, null, null, null]),
      'denied'
    )
    approved = () => live() && allowed({ kind: 'author' })
  } else if (operation.kind === 'remember' && provision.desktopSetup === true) {
    const record = parseKnowledgeRecord(actor, ...operation.args)
    approved = () =>
      live() &&
      allowed({ kind: 'read' }) &&
      allowed({ kind: 'retain', record }) &&
      allowed({
        kind: 'use',
        request: { ...record, operation: 'remember', current: record.creator }
      }) &&
      allowed({ kind: 'write' })
  } else {
    return
  }
  requireThat(provision.desktopSetup === true && approved(), 'denied')
  close()
  await provisionKnowledgeScope(directory, actor, approved, provision, live)
  requireThat(approved(), 'denied')
}
export function explainDeniedScope(directory: string, actor: Identity) {
  const path = join(directory, 'loupist', 'knowledge-v1.sqlite')
  const lease = pinKnowledgeFile(path)
  try {
    const db = new Database(path, { fileMustExist: true, readonly: true })
    try {
      db.exec('PRAGMA trusted_schema=OFF; BEGIN')
      requireLayout(db)
      const { hostId, projectId, viewerId } = actor.principal
      const scope = JSON.stringify({ hostId, owner: { [actor.ownerKind]: projectId } })
      const access = db
        .prepare('SELECT 1 FROM scope_access WHERE scope=? AND viewer=? AND enabled=1 AND epoch>0')
        .get(scope, viewerId)
      if (!access && db.prepare('SELECT 1 FROM scope_access WHERE scope=?').get(scope)) {
        return
      }
      const config = db
        .prepare('SELECT document FROM config WHERE scope=? ORDER BY revision DESC LIMIT 1')
        .get(scope)
      lease.check()
      if (!config) {
        throw new KnowledgeFailure('setup-required')
      }
      if (
        access &&
        typeof config.document === 'string' &&
        JSON.parse(config.document).settings === 'off'
      ) {
        throw new KnowledgeFailure('disabled')
      }
    } finally {
      db.close()
    }
  } finally {
    lease.close()
  }
}
