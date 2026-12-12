import { randomUUID } from 'node:crypto'
import type { GraphUpdate, PublishedGraphPacket, PublishedView } from '../../shared/knowledge-graph'
import type { PortfolioTarget } from '../../shared/portfolio/desktop'
import type { SubscribeDesktopGraph } from '../aie/desktop-knowledge-graph'
import type { createDesktopPortfolio } from '../aie/portfolio/desktop-portfolio'
import { paperCommand } from '../aie/portfolio/paper-book'
import { watchAccess } from '../aie/view-settings/access-deadline'

type BindOwner = ReturnType<typeof createDesktopPortfolio>['bindOwner']

function matches(target: PortfolioTarget, view: PublishedView, packet: PublishedGraphPacket) {
  const { current, snapshot } = packet
  return (
    snapshot.schemaVersion === 1 &&
    packet.revision === snapshot.revision &&
    !!packet.revision &&
    !!current.epoch &&
    current.epoch === snapshot.scope.epoch &&
    [current, snapshot.scope].every(
      (scope) =>
        scope.host === 'local' &&
        scope.view === view &&
        scope.viewer === target.viewer &&
        scope.kind === target.kind &&
        scope.owner === target.owner &&
        scope.workspace === target.workspace &&
        scope.instance === target.instance &&
        scope.sessionId === target.sessionId
    )
  )
}

export function createGraphChannel(
  bind: BindOwner,
  trusted: () => boolean,
  send: (update: GraphUpdate) => void,
  subscribe: SubscribeDesktopGraph,
  shutdown: AbortSignal,
  assertAdmission: () => void
) {
  let active: { id: string; close: () => void; start: () => Promise<boolean> } | undefined
  let newest = 0

  function prepare(target: PortfolioTarget, view: PublishedView) {
    active?.close()
    const id = randomUUID()
    let sequence = 0
    let started = false
    let received = false
    let renew: (() => void) | undefined
    let pending: PublishedGraphPacket | undefined
    let route: ReturnType<BindOwner> = null
    const lifetime = new AbortController()

    function close() {
      if (lifetime.signal.aborted) {
        return
      }
      if (active?.id === id) {
        active = undefined
      }
      pending = undefined
      shutdown.removeEventListener('abort', close)
      route?.signal.removeEventListener('abort', close)
      lifetime.abort()
      try {
        route?.close()
      } catch {
        // A failed route cleanup must still withdraw visible data.
      }
      try {
        if (started && trusted()) {
          send({ id, sequence: ++sequence, packet: null })
        }
      } catch {
        // The captured frame can disappear during disposal.
      }
    }

    function current() {
      try {
        if (
          active?.id === id &&
          !shutdown.aborted &&
          !lifetime.signal.aborted &&
          trusted() &&
          route?.current()
        ) {
          assertAdmission()
          renew?.()
          return !lifetime.signal.aborted
        }
      } catch {
        // Admission loss has no event on the profile owner.
      }
      close()
      return false
    }
    function deliver(packet: PublishedGraphPacket) {
      try {
        if (received || !current() || !matches(target, view, packet)) {
          close()
        } else {
          received = true
          pending = packet
        }
      } catch {
        close()
      }
    }
    async function start() {
      if (started || !current()) {
        close()
        return false
      }
      started = true
      try {
        renew = watchAccess(lifetime.signal, current, close)
        const allowed = await subscribe(
          { target, view, signal: lifetime.signal, current },
          deliver,
          close
        )
        if (!allowed || !current() || !pending) {
          close()
          return false
        }
        send({ id, sequence: ++sequence, packet: pending })
        pending = undefined
        return current()
      } catch {
        close()
        return false
      }
    }
    assertAdmission()
    route = bind(target, trusted, close)
    if (!route || lifetime.signal.aborted || route.signal.aborted || shutdown.aborted) {
      route?.close()
      return null
    }
    route.signal.addEventListener('abort', close, { once: true })
    active = { id, close, start }
    shutdown.addEventListener('abort', close, { once: true })
    return id
  }

  return {
    close: () => active?.close(),
    async request(value: unknown) {
      if (
        !trusted() ||
        shutdown.aborted ||
        !value ||
        typeof value !== 'object' ||
        !('action' in value)
      ) {
        return null
      }
      if (
        value.action === 'prepare' &&
        'sequence' in value &&
        'target' in value &&
        'view' in value &&
        Object.keys(value).length === 4 &&
        (value.view === 'world' || value.view === 'lens') &&
        typeof value.sequence === 'number' &&
        Number.isSafeInteger(value.sequence) &&
        value.sequence > newest
      ) {
        const parsed = paperCommand.safeParse({ action: 'open', target: value.target })
        if (!parsed.success || parsed.data.action !== 'open') {
          return null
        }
        newest = value.sequence
        return prepare(parsed.data.target, value.view)
      }
      if (
        !active ||
        !('id' in value) ||
        value.id !== active.id ||
        Object.keys(value).length !== 2
      ) {
        return null
      }
      if (value.action === 'subscribe') {
        return active.start()
      }
      if (value.action === 'close') {
        active.close()
      }
      return null
    }
  }
}
