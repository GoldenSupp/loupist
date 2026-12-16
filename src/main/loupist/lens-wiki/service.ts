import { lensRequest, type LensRequest } from '../../../shared/loupist/lens-request'
import type { Access } from '../workspace-access'
import { key, requireThat } from '../contract'
import { worldDestination } from '../investment-storage'
import { profileStorage } from '../storage/client'
import { worldReadLifetime } from '../world/publisher'
import type { LensWork } from './worker'

export type LensHost = {
  profileDir: string
  scopeKey: string
  access: Access
  signal: AbortSignal
  actor: 'user' | 'agent'
  current: () => boolean
}

function check(host: LensHost) {
  requireThat(
    !host.signal.aborted &&
      host.current() &&
      host.access.current() &&
      host.access.project === host.scopeKey &&
      host.access.directory === host.profileDir,
    'denied'
  )
}

async function dispatch(host: LensHost, request: LensWork['request'], instructed = false) {
  check(host)
  const { access, actor, scopeKey } = host
  const { profile, installation, projectId } = access
  const viewer = key('knowledge.local.viewer', profile.id, profile.createdAt, installation)
  const scope = JSON.stringify({ hostId: installation, owner: { project: projectId } })
  const destination = worldDestination(installation, profile.id, viewer, {
    owner: JSON.stringify(['project', projectId]),
    viewer: JSON.stringify([profile.id, null, null, null]),
    host: 'local',
    kind: 'project',
    view: 'lens',
    workspace: access.workspace,
    sessionId: key('knowledge.desktop', access.scope)
  })
  const live = ['worldCommit', 'page.show', 'check.evaluate', 'check.upsert', 'compare'].includes(
    request.action
  )
  const signal = live ? worldReadLifetime(host.signal) : host.signal
  let world: LensWork['world']
  if (live) {
    const { openWorldBinding } = await import('../knowledge/world-exchange')
    try {
      world = (await openWorldBinding(access, signal, actor === 'user')).toSnapshot()
    } catch {
      check(host)
      signal.throwIfAborted()
    }
  }
  check(host)
  const storage = profileStorage(host.profileDir)
  return storage.lens(
    { scopeKey, actor, instructed, legacy: { viewer, scope, destination }, request, world },
    host.current,
    signal
  )
}

export async function readLensRules(host: LensHost) {
  const body = await dispatch(host, { action: 'activeRules' })
  return typeof body === 'string' ? body : undefined
}
export async function hasLensContent(host: LensHost) {
  return (await dispatch(host, { action: 'hasContent' })) === true
}
export async function onWorldCommit(host: LensHost) {
  if (!(await dispatch(host, { action: 'hasEnabledChecks' }))) {
    return false
  }
  return (await dispatch(host, { action: 'worldCommit' })) === true
}

export async function executeLens(host: LensHost, input: unknown): Promise<unknown> {
  check(host)
  const request: LensRequest = lensRequest.parse(input)
  const { access, signal } = host
  if (host.actor === 'agent' && request.input?.userInstructed === true) {
    const { takeLensInstruction } = await import('../context/lens-instruction')
    check(host)
    requireThat(takeLensInstruction(access.session, request), 'user_instruction_required')
  }
  if (
    request.action === 'world.import' ||
    request.action === 'world.export' ||
    request.action === 'world.imports'
  ) {
    const { exportWorld, importWorldBundle, listWorldImports, decodeWorldBundle } =
      await import('../knowledge/world-exchange')
    check(host)
    switch (request.action) {
      case 'world.export':
        return { bundle: await exportWorld(access, signal) }
      case 'world.imports':
        requireThat(host.actor === 'user', 'denied')
        return listWorldImports(access, signal)
      case 'world.import': {
        requireThat(request.bundle, 'invalid')
        if (request.input?.previewOnly === true) {
          requireThat(host.actor === 'user', 'denied')
          const { sha256 } = decodeWorldBundle(request.bundle)
          const worlds = await listWorldImports(access, signal)
          return worlds.some((w) => w.sha256 === sha256) ? { imported: false } : { preview: true }
        }
        const result = await importWorldBundle(access, signal, request.bundle)
        const lensAlert =
          result.imported && host.actor === 'user' && (await onWorldCommit(host).catch(() => false))
        return { ...result, lensAlert }
      }
    }
  }
  return dispatch(host, request, request.input?.userInstructed === true)
}
