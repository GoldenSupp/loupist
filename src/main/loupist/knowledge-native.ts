import { randomUUID } from 'node:crypto'
import { binaryEnvelope, loadKnowledgeAddon } from './knowledge-addon'
import { extname, isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { isMainThread } from 'node:worker_threads'
import {
  application,
  identity,
  KnowledgeFailure,
  review,
  type Call,
  type Identity
} from './knowledge-boundary'
import type { KnowledgeNative } from './knowledge-host'
import type { WorldCommand } from './graph/world'
import type { AuthorNativeCommand } from './world/operation'

type Action = Call['action'] | 'preview' | 'confirm'
type Options = {
  addonPath: string
  addonSha256: string
  storePath: string
  current(): Identity | undefined
  canUse(actor: Identity, action: Action): boolean
  canWrite(actor: Identity, action: 'stage' | 'apply' | 'confirm'): boolean
}

function unavailable(): never {
  throw new KnowledgeFailure('unavailable')
}

function decode(result: unknown): unknown {
  if (typeof result !== 'string') {
    return unavailable()
  }
  const reply: unknown = JSON.parse(result)
  if (!reply || typeof reply !== 'object' || Object.keys(reply).length !== 1) {
    return unavailable()
  }
  if ('Ok' in reply) {
    return reply.Ok
  }
  if ('Err' in reply) {
    switch (reply.Err) {
      case 'invalid':
      case 'unsupported':
      case 'missing':
      case 'denied':
      case 'stale':
      case 'conflict':
      case 'unconfirmed':
        throw new KnowledgeFailure(reply.Err)
    }
  }
  return unavailable()
}

// Keep failed cleanup reachable even if the open reply was lost and no owner escaped.
const pendingDisposals = new Set<() => void>()

// The owner supplies a protected canonical path, a trusted digest and a secured store path.
export async function openKnowledgeNative(options: Options) {
  const { addonPath, addonSha256, storePath } = options
  if (
    isMainThread ||
    !isAbsolute(addonPath) ||
    extname(addonPath) !== '.node' ||
    !isAbsolute(storePath)
  ) {
    return unavailable()
  }
  const { dispatch, binary, pin } = await loadKnowledgeAddon(addonPath, addonSha256)
  for (const retry of pendingDisposals) {
    retry()
  }
  const lease = pin?.(storePath)
  const session = randomUUID()
  let state: 'active' | 'disposing' | 'closed' = 'active'

  function exchange(command: object, revoked?: Int32Array, framed = false): unknown {
    try {
      if (state === 'active') {
        lease?.check()
      }
      const bytes = JSON.stringify({ session, command })
      if (revoked && (framed || Buffer.byteLength(bytes) > 131072)) {
        return decode(binary(binaryEnvelope(Buffer.from(bytes)), revoked))
      }
      return decode(revoked ? dispatch(bytes, revoked) : dispatch(bytes))
    } catch (error) {
      if (error instanceof KnowledgeFailure) {
        throw error
      }
      return unavailable()
    } finally {
      if (state === 'active') {
        lease?.check()
      }
    }
  }

  function send(command: object) {
    if (state !== 'active') {
      return unavailable()
    }
    return exchange(command)
  }

  function guarded(command: WorldCommand | AuthorNativeCommand, revoked: Int32Array) {
    const actor = command.op === 'world' ? command.current.identity : command.identity
    if (
      state !== 'active' ||
      command.version !== 1 ||
      actor.actor !== 'user' ||
      !isDeepStrictEqual(options.current(), actor) ||
      Atomics.load(revoked, 0) !== 0
    ) {
      return unavailable()
    }
    if (command.op === 'world') {
      const {
        input: { head, nodes, edges, citations },
        query
      } = command
      const slot = randomUUID()
      const count = Math.max(nodes.length, edges.length, citations.length, query.seeds.length)
      for (let offset = 0; offset < count; offset += 32) {
        if (Atomics.load(revoked, 0) !== 0 || !isDeepStrictEqual(options.current(), actor)) {
          return unavailable()
        }
        const end = offset + 32
        const { op, ...request } = command
        const index = offset / 32
        const reply = exchange(
          {
            op: `${op}Page`,
            slot,
            index,
            last: end >= count,
            request: {
              ...request,
              input: {
                head,
                nodes: nodes.slice(offset, end),
                edges: edges.slice(offset, end),
                citations: citations.slice(offset, end)
              },
              query: { ...query, seeds: query.seeds.slice(offset, end) }
            }
          },
          revoked
        )
        if (end >= count) {
          return reply
        }
        if (reply !== index + 1) {
          return unavailable()
        }
      }
      return unavailable()
    }
    return exchange(command, revoked, command.action === 'journal')
  }

  function close() {
    if (state === 'closed') {
      return
    }
    state = 'disposing'
    pendingDisposals.add(close)
    if (exchange({ op: 'close' }) !== null) {
      return unavailable()
    }
    pendingDisposals.delete(close)
    lease?.close()
    state = 'closed'
  }

  function discardSession() {
    try {
      close()
    } catch {
      // Explicit close or the next open retries only this generation.
    }
  }

  function allowed(actor: Identity, action: Action) {
    if (state !== 'active') {
      return unavailable()
    }
    try {
      const supplied = identity.parse(actor)
      const live = identity.parse(options.current())
      if (
        isDeepStrictEqual(supplied, live) &&
        options.canUse(structuredClone(live), action) === true &&
        (!(action === 'stage' || action === 'apply' || action === 'confirm') ||
          options.canWrite(structuredClone(live), action) === true)
      ) {
        return live
      }
    } catch {
      return unavailable()
    }
    throw new KnowledgeFailure('denied')
  }

  const native: KnowledgeNative = {
    stage(actor, request, document) {
      const bytes = JSON.stringify(request)
      const value = structuredClone(document)
      return send({
        op: 'stage',
        identity: allowed(actor, 'stage'),
        request: bytes,
        document: value
      })
    },
    call(actor, request) {
      const bytes = JSON.stringify(request)
      const value: unknown = JSON.parse(bytes)
      if (!value || typeof value !== 'object' || !('action' in value)) {
        throw new KnowledgeFailure('invalid')
      }
      switch (value.action) {
        case 'draft':
        case 'inspect':
        case 'receipt':
        case 'apply':
          return send({ op: 'call', identity: allowed(actor, value.action), request: bytes })
        default:
          throw new KnowledgeFailure('invalid')
      }
    },
    preview(actor, request) {
      const slot = randomUUID()
      let live = true
      function release() {
        if (!live || state !== 'active') {
          return
        }
        live = false
        try {
          if (send({ op: 'release', slot }) !== null) {
            discardSession()
          }
        } catch {
          // A lost disposal reply invalidates the whole session.
          discardSession()
        }
      }
      try {
        const value = structuredClone(request)
        const issued = allowed(actor, 'preview')
        const parsed = review.safeParse(
          send({ op: 'preview', identity: issued, request: JSON.stringify(value), slot })
        )
        if (!parsed.success || parsed.data.draft.draftId !== value.draftId) {
          return unavailable()
        }
        return {
          display: parsed.data,
          confirm(user, approved) {
            if (!live || state !== 'active') {
              throw new KnowledgeFailure('denied')
            }
            try {
              const input = application.safeParse(approved)
              const current = allowed(user, 'confirm')
              if (!input.success || !isDeepStrictEqual(issued, current)) {
                throw new KnowledgeFailure('denied')
              }
              return send({ op: 'confirm', identity: current, slot, approved: input.data })
            } finally {
              release()
            }
          },
          release
        }
      } catch (error) {
        release()
        throw error
      }
    }
  }

  try {
    if (send({ op: 'open', path: storePath }) !== 1) {
      return unavailable()
    }
  } catch {
    // A failed reply may follow a successful open. Close only this generation.
    discardSession()
    return unavailable()
  }
  return {
    get active() {
      return state === 'active'
    },
    world(command: WorldCommand, revoked: Int32Array) {
      return command.op === 'world' ? guarded(command, revoked) : unavailable()
    },
    author(command: AuthorNativeCommand, revoked: Int32Array) {
      return command.op === 'author' ? guarded(command, revoked) : unavailable()
    },
    get native() {
      if (state !== 'active') {
        return unavailable()
      }
      return native
    },
    get disposalPending() {
      return state === 'disposing'
    },
    close,
    retained: () => send({ op: 'count' })
  }
}
