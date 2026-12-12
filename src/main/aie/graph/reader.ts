import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { requireThat } from '../contract'
import { identity } from '../knowledge-boundary'
import type { DispatchKnowledge, KnowledgeSession, Permission } from '../knowledge-operations'
import type { LensHead } from '../lens/lens'
import type { WorldContext } from '../desktop-knowledge-graph'
import type { GraphDelivery } from './desktop'
import { approval, matchesScope, type Edition, type Reviewed } from './publication'
import { project } from './projection'
import { command, type GraphGrant } from './world'

export type GraphAuthority = {
  signal: AbortSignal
  publication(): Edition | undefined
  current(): (GraphGrant & { lens?: LensHead; lensGeneration?: number }) | undefined
  // The main host attests every source, typed dependency and destination at these boundaries.
  allows(data: Reviewed, action: 'use' | 'deliver'): boolean
}

export function graphSession(context: WorldContext, access: GraphAuthority, stop: () => void) {
  const { identity: actor, profileId, scope, signal, check } = context
  const current = (): KnowledgeSession | undefined => {
    try {
      check()
      const grant = access.current()
      requireThat(
        grant &&
          grant.profileId === profileId &&
          same(grant.scope, scope) &&
          same(grant.head.identity, actor) &&
          !access.signal.aborted &&
          grant.enrolled === true &&
          grant.canRead === true &&
          grant.canResolve === true,
        'denied'
      )
      return {
        identity: actor,
        profileId,
        signal,
        graph: access,
        permissions: {
          canRead: (candidate) => same(candidate, actor),
          canWrite: () => false,
          canRepair: () => false,
          canUse: () => false,
          canRetain: () => false,
          authorize: () => false
        }
      }
    } catch {
      stop()
      return undefined
    }
  }
  return current
}

export async function readGraph(
  profileId: string,
  resolve: () => KnowledgeSession | undefined,
  lifetime: AbortSignal,
  dispatch: DispatchKnowledge,
  workerSignal: () => AbortSignal | undefined,
  destination: GraphDelivery
) {
  const initial = resolve()
  const access = initial?.graph
  const edition = access?.publication()
  requireThat(initial && access && edition, 'denied')
  const { data } = edition
  const { lens, ...fields } = data
  requireThat(
    approval.safeParse(fields).success &&
      matchesScope(data) &&
      !!lens === (data.scope.view === 'lens'),
    'denied'
  )
  const actor = identity.parse(initial.identity)
  const grant = structuredClone(access.current())
  requireThat(
    grant &&
      actor.actor === 'user' &&
      same(actor, data.head.identity) &&
      profileId === data.profileId &&
      same(data.lens?.input.head, grant.lens) &&
      data.lens?.generation === grant.lensGeneration,
    'denied'
  )
  const query = command(data, grant)
  const revoke = new AbortController()
  const active = AbortSignal.any([
    lifetime,
    initial.signal,
    access.signal,
    edition.signal,
    revoke.signal
  ])
  const revoked = new Int32Array(new SharedArrayBuffer(4))
  let worker: AbortSignal | undefined
  const retire = () => revoke.abort()
  const stop = () => Atomics.store(revoked, 0, 1)
  active.addEventListener('abort', stop, { once: true })
  let handed = false
  function live(action: 'use' | 'deliver' = 'use') {
    const current = resolve()
    requireThat(
      !active.aborted &&
        current &&
        current.profileId === profileId &&
        current.graph === access &&
        current.signal === initial?.signal &&
        same(current.identity, actor) &&
        current.permissions.canRead(structuredClone(actor)) === true &&
        access?.allows(data, action) === true &&
        access.publication() === edition &&
        same(access.current(), grant) &&
        !active.aborted &&
        (!worker || worker === workerSignal()),
      'denied'
    )
  }
  function check(permission: Permission) {
    if (permission.kind === 'graph') {
      const signal = workerSignal()
      requireThat(signal && !signal.aborted && (!worker || worker === signal), 'denied')
      if (!worker) {
        worker = signal
        worker.addEventListener('abort', retire, { once: true })
      }
    } else if (permission.kind !== 'read') {
      return false
    }
    live()
    return true
  }
  async function read() {
    live()
    const result = await dispatch(
      randomUUID(),
      { kind: 'begin', identity: actor, revoked, operation: { kind: 'graph', query } },
      active,
      check
    )
    requireThat(worker && !worker.aborted && result.kind === 'graph', 'denied')
    live()
    return result.value
  }
  try {
    const first = await read()
    const packet = project(edition, first, randomUUID(), active)
    live('deliver')
    const last = await read()
    requireThat(same(first, last), 'stale')
    live()
    live('deliver')
    active.addEventListener(
      'abort',
      () => {
        worker?.removeEventListener('abort', retire)
        destination.withdraw()
      },
      { once: true }
    )
    destination.deliver(packet)
    live('deliver')
    handed = true
  } finally {
    stop()
    active.removeEventListener('abort', stop)
    if (!handed) {
      worker?.removeEventListener('abort', retire)
      retire()
    }
  }
}
