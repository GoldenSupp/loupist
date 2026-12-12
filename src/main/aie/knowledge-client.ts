import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { requireThat } from './contract'
import { identity } from './knowledge-boundary'
import { readGraph } from './graph/reader'
import { bindAuthor } from './knowledge-author'
import type { GraphDelivery } from './graph/desktop'
import type {
  DispatchKnowledge,
  KnowledgeOperation,
  KnowledgeResult,
  KnowledgeSession,
  KnowledgeTurn,
  Permission,
  ProfileKnowledgeOptions,
  Scope
} from './knowledge-operations'
import type { KnowledgeSetupPort } from './knowledge-setup'

function authorize(
  session: KnowledgeSession,
  permission: Exclude<Permission, { kind: 'native' }>,
  recovering: boolean
) {
  const { identity: actor, permissions } = session
  if (permissions.canRead(structuredClone(actor)) !== true) {
    return false
  }
  switch (permission.kind) {
    case 'graph':
    case 'author':
      return false
    case 'read':
      return true
    case 'write':
      return permissions.canWrite(structuredClone(actor)) === true
    case 'retain':
      return (
        permissions.canWrite(structuredClone(actor)) === true &&
        permissions.canRetain(structuredClone(permission.record)) === true
      )
    case 'use':
      return permissions.canUse(structuredClone(permission.request)) === true
    case 'authorize': {
      const [access, action] = permission.args
      if (
        recovering &&
        action === 'apply' &&
        permissions.canRepair(structuredClone(access)) !== true
      ) {
        return false
      }
      return permissions.authorize(...structuredClone(permission.args)) === true
    }
  }
}

async function waitForPresenter<T>(signal: AbortSignal, run: () => Promise<T>) {
  signal.throwIfAborted()
  const cancelled = Promise.withResolvers<never>()
  const stop = () => cancelled.reject(new Error('denied'))
  signal.addEventListener('abort', stop, { once: true })
  try {
    return await Promise.race([cancelled.promise, run()])
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

export function createProfileKnowledge<Context>(
  options: ProfileKnowledgeOptions<Context>,
  lifetime: AbortSignal,
  dispatch: DispatchKnowledge,
  workerSignal: () => AbortSignal | undefined
) {
  const heads = new Map<string, number>()
  let parked: { ticket: string; scope: string; base: number; stop: AbortController } | undefined
  const { profileId } = options

  function bind(context: Context, signal?: AbortSignal) {
    async function run(operation: KnowledgeOperation) {
      requireThat(!lifetime.aborted && !signal?.aborted, 'denied')
      function resolveSession() {
        try {
          return options.current(context)
        } catch {
          throw new Error('denied')
        }
      }
      const initial = resolveSession()
      const parsed = identity.safeParse(initial?.identity)
      requireThat(initial?.signal && initial.profileId === profileId && parsed.success, 'denied')
      const actor = parsed.data
      const { hostId, projectId } = actor.principal
      const scope: Scope = { hostId, projectId, ownerKind: actor.ownerKind }
      const key = JSON.stringify(scope)
      const generation = initial.signal
      const presenter = initial.consent
      const reviewing = operation.kind === 'review'
      const stop = new AbortController()
      const active = AbortSignal.any([
        lifetime,
        generation,
        stop.signal,
        ...(signal ? [signal] : []),
        ...(reviewing ? [AbortSignal.timeout(45_000)] : [])
      ])
      const cleanup = new AbortController()
      const presenting = AbortSignal.any([active, cleanup.signal])
      const ticket = randomUUID()
      const revoked = new Int32Array(new SharedArrayBuffer(4))
      const revoke = () => Atomics.store(revoked, 0, 1)
      let use: Extract<Permission, { kind: 'use' }> | undefined
      let access: Extract<Permission, { kind: 'authorize' }> | undefined
      let retain: Extract<Permission, { kind: 'retain' }> | undefined
      let invited = false
      let worker: AbortSignal | undefined
      const disconnect = () => stop.abort()

      function current() {
        const session = resolveSession()
        requireThat(
          !active.aborted &&
            !worker?.aborted &&
            session &&
            session.profileId === profileId &&
            session.signal === generation &&
            isDeepStrictEqual(session.identity, actor) &&
            (!reviewing || (presenter && session.consent === presenter)),
          'denied'
        )
        return session
      }

      function check(permission: Permission): boolean {
        if (permission.kind === 'native') {
          return (
            !!use && !!access && access.args[1] === permission.action && check(use) && check(access)
          )
        }
        if (permission.kind === 'write' && (!retain || !check(retain))) {
          return false
        }
        const permitted = authorize(current(), permission, operation.kind === 'recover')
        if (permitted && permission.kind === 'retain') {
          retain = permission
        }
        if (permitted && permission.kind === 'use') {
          use = permission
        }
        if (permitted && permission.kind === 'authorize') {
          access = permission
        }
        current()
        return permitted
      }

      function deliver(action: 'display' | 'deliver' = 'deliver') {
        requireThat(use && check(use), 'denied')
        if (operation.kind === 'remember') {
          return
        }
        requireThat(access && access.args[1] === action && check(access), 'denied')
        return access.args[0]
      }

      function turn(knowledge: KnowledgeTurn) {
        return dispatch(ticket, knowledge, active, check)
      }

      function invalidate(head: number) {
        const previous = heads.get(key) ?? -1
        requireThat(head >= previous, 'stale')
        if (parked?.scope === key && parked.stop !== stop && parked.base < head) {
          parked.stop.abort()
        }
        if (head > previous) {
          options.invalidate(scope, head)
          heads.set(key, head)
        }
      }

      // Check at the public return boundary, after presenter cleanup and its revocation callbacks.
      function finish(result: KnowledgeResult) {
        function handoff() {
          try {
            deliver()
            if (
              (result.kind === 'recovered' || result.kind === 'decision') &&
              'headRevision' in result.value
            ) {
              invalidate(result.value.headRevision)
              deliver()
            }
          } catch (error) {
            throw new Error(
              error instanceof Error && error.message === 'stale' ? 'stale' : 'denied'
            )
          }
        }
        return { result, handoff }
      }

      active.addEventListener('abort', revoke, { once: true })
      try {
        requireThat(check({ kind: 'read' }), 'denied')
        const result = await turn({
          kind: 'begin',
          identity: actor,
          operation: structuredClone(operation),
          revoked
        })
        if (result.kind !== 'invited') {
          return finish(result)
        }
        invited = true
        requireThat(presenter && reviewing, 'denied')
        worker = workerSignal()
        requireThat(worker && !worker.aborted, 'denied')
        worker.addEventListener('abort', disconnect, { once: true })
        const offer = deliver('display')
        requireThat(offer && offer.binding.input.base >= (heads.get(key) ?? -1), 'stale')
        parked = { ticket, scope: key, base: offer.binding.input.base, stop }
        await waitForPresenter(presenting, () => presenter.ready(presenting))
        const shown = await turn({ kind: 'display' })
        requireThat(shown.kind === 'display', 'unavailable')
        deliver('display')
        const answer = await waitForPresenter(presenting, () =>
          presenter.decide(shown.prompt, presenting)
        )
        const { requestId, choice } = answer
        requireThat(
          requestId === shown.prompt.requestId && (choice === 'approve' || choice === 'decline'),
          'denied'
        )
        deliver('display')
        const decision = await turn({ kind: 'answer', answer: { requestId, choice } })
        invited = false
        requireThat(decision.kind === 'decision', 'unavailable')
        return finish(decision)
      } catch (error) {
        if (
          error instanceof Error &&
          [
            'invalid',
            'unsupported',
            'missing',
            'unconfirmed',
            'denied',
            'stale',
            'conflict'
          ].includes(error.message)
        ) {
          throw new Error(error.message)
        }
        throw new Error('unavailable')
      } finally {
        if (parked?.stop === stop) {
          parked = undefined
        }
        worker?.removeEventListener('abort', disconnect)
        active.removeEventListener('abort', revoke)
        revoke()
        cleanup.abort()
        if (invited) {
          await turn({ kind: 'cancel' }).catch(() => {})
        }
      }
    }

    const port: KnowledgeSetupPort = {
      async stage(...args) {
        const { result, handoff } = await run({ kind: 'stage', args })
        requireThat(result.kind === 'staged', 'unavailable')
        handoff()
        return result.value
      }
    }
    const active = signal ? AbortSignal.any([lifetime, signal]) : lifetime
    const current = () => options.current(context)
    return {
      port,
      author: bindAuthor(profileId, current, active, dispatch, workerSignal),
      readGraph(destination: GraphDelivery) {
        return readGraph(profileId, current, active, dispatch, workerSignal, destination)
      },
      async remember(...args: Extract<KnowledgeOperation, { kind: 'remember' }>['args']) {
        const { result, handoff } = await run({ kind: 'remember', args })
        requireThat(result.kind === 'remembered', 'unavailable')
        handoff()
      },
      async requestDecision(draftId: string) {
        const { result, handoff } = await run({ kind: 'review', draftId })
        requireThat(result.kind === 'decision', 'unavailable')
        handoff()
        return result.value
      },
      async recover(draftId: string) {
        const { result, handoff } = await run({ kind: 'recover', draftId })
        requireThat(result.kind === 'recovered', 'unavailable')
        handoff()
        return result.value
      }
    }
  }

  function retireReview(ticket: string) {
    if (parked?.ticket === ticket) {
      parked.stop.abort()
    }
  }

  return { bind, retireReview }
}
