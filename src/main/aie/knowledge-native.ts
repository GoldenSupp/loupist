import { createHash, randomUUID } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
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
let loaded: { path: string; sha256: string; addon: unknown } | undefined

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
  let addon: unknown
  try {
    const file = await lstat(addonPath, { bigint: true })
    if (!file.isFile() || file.nlink !== 1n || (await realpath(addonPath)) !== addonPath) {
      return unavailable()
    }
    const digest = createHash('sha256')
      .update(await readFile(addonPath))
      .digest('hex')
    // Recheck identity after I/O, then keep cache validation and session open in the same turn.
    const current = await lstat(addonPath, { bigint: true })
    const load = createRequire(addonPath)
    if (
      digest !== addonSha256 ||
      !current.isFile() ||
      current.nlink !== 1n ||
      current.dev !== file.dev ||
      current.ino !== file.ino ||
      current.ctimeNs !== file.ctimeNs ||
      load.resolve(addonPath) !== addonPath
    ) {
      return unavailable()
    }
    // A cached module can outlive the file that supplied it. Upgrades require a fresh worker.
    const cached = load.cache[addonPath]
    if (loaded) {
      if (
        loaded.path !== addonPath ||
        loaded.sha256 !== addonSha256 ||
        cached?.exports !== loaded.addon
      ) {
        return unavailable()
      }
      addon = loaded.addon
    } else {
      if (cached) {
        return unavailable()
      }
      addon = load(addonPath)
      loaded = { path: addonPath, sha256: addonSha256, addon }
    }
  } catch {
    return unavailable()
  }
  if (!addon || typeof addon !== 'object' || !('knowledgeV1' in addon)) {
    return unavailable()
  }
  const dispatch = typeof addon.knowledgeV1 === 'function' ? addon.knowledgeV1 : unavailable()
  for (const retry of pendingDisposals) {
    retry()
  }
  const session = randomUUID()
  let state: 'active' | 'disposing' | 'closed' = 'active'

  function exchange(command: object, revoked?: Int32Array): unknown {
    try {
      const bytes = JSON.stringify({ session, command })
      if (revoked && Buffer.byteLength(bytes) > 131072) {
        return unavailable()
      }
      return decode(revoked ? dispatch(bytes, revoked) : dispatch(bytes))
    } catch (error) {
      if (error instanceof KnowledgeFailure) {
        throw error
      }
      return unavailable()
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
    return exchange(command, revoked)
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
