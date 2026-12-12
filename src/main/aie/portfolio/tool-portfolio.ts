import {
  createPortfolioAdapter,
  type DeliveryReceipt,
  type PortfolioAdapter,
  type PortfolioAuthority,
  type PortfolioGrant
} from './portfolio-adapter'

type Delivery = Readonly<{ receipt: DeliveryReceipt; body: Uint8Array }>
type Result = ReturnType<PortfolioAdapter['ingest']>

// The approved host owns the receipt independently of the untrusted JSON and stops on abort.
export type PortfolioTransport = {
  requestSnapshot(signal: AbortSignal): Promise<Delivery>
  subscribe?(
    signal: AbortSignal,
    deliver: (delivery: Delivery) => void,
    disconnected: () => void
  ): void
}

type ToolAuthority = PortfolioAuthority & {
  transport: PortfolioTransport
  paneTabId: string
  sourceLabel: string
}

const maxFrameBytes = 1024 * 1024
const maxChanges = 1024
// The book retains every accepted original until the grant ends.
const maxObservations = 65_536
const boundGrants = new WeakSet<PortfolioGrant>()

function decode(body: Uint8Array): unknown {
  if (!(body instanceof Uint8Array) || body.byteLength > maxFrameBytes) {
    return null
  }
  try {
    const frame = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    const delta = frame.kind === 'delta'
    const rows = delta ? frame.upserts : frame.holdings
    const removed = delta ? frame.removed : []
    if (
      !Array.isArray(rows) ||
      !Array.isArray(removed) ||
      rows.length + removed.length > maxChanges ||
      (delta && frame.baseRevision !== frame.revision - 1) ||
      rows.some((row) => row?.assetId !== null)
    ) {
      return null
    }
    return frame
  } catch {
    return null
  }
}

export function createToolPortfolio(
  grant: PortfolioGrant,
  resolve: () => ToolAuthority | null,
  nowUs: () => number,
  currencies: readonly string[] = []
) {
  if (grant.scope.origin !== 'tool' || boundGrants.has(grant)) {
    return null
  }
  let initial: ToolAuthority | null
  try {
    initial = resolve()
  } catch {
    return null
  }
  if (
    initial?.grant !== grant ||
    !initial.transport ||
    !initial.paneTabId?.trim() ||
    typeof initial.sourceLabel !== 'string' ||
    !initial.session
  ) {
    return null
  }
  const { paneTabId, transport, sourceLabel } = initial
  const agent = initial.session.agentSessionAgent
  const bound = createPortfolioAdapter(
    grant,
    () => {
      const active = resolve()
      return active?.transport === transport &&
        active.paneTabId === paneTabId &&
        active.sourceLabel === sourceLabel &&
        active.session.agentSessionAgent === agent
        ? active
        : null
    },
    currencies
  )
  const current = bound?.read(nowUs(), 0)?.scope
  if (!bound || !current || boundGrants.has(grant)) {
    bound?.revoke()
    return null
  }
  boundGrants.add(grant)
  const adapter = bound
  const label = sourceLabel.trim()
  const publicLabel =
    label.length <= 128 &&
    !/[\p{Cc}\p{Cf}]/u.test(label) &&
    ![current.grantId, current.accountId].some((id) => id && label.includes(id))
      ? label
      : ''
  const lifetime = new AbortController()
  const { signal } = lifetime
  const listeners = new Set<() => void>()
  let stream: AbortController | null = null
  let pending: AbortController | null = null
  let observations = 0

  function publish() {
    listeners.forEach((notify) => notify())
  }

  function stop() {
    const previous = stream
    const request = pending
    stream = null
    pending = null
    previous?.abort()
    request?.abort()
  }

  function close() {
    if (signal.aborted) {
      return
    }
    grant.signal.removeEventListener('abort', close)
    adapter.revoke()
    lifetime.abort()
    stop()
    publish()
    listeners.clear()
  }
  grant.signal.addEventListener('abort', close, { once: true })

  function read(maxAgeUs: number) {
    if (signal.aborted || !Number.isSafeInteger(maxAgeUs) || maxAgeUs < 0) {
      return null
    }
    const view = adapter.read(nowUs(), maxAgeUs)
    if (!view) {
      close()
    }
    return view
  }

  function report(maxAgeUs: number) {
    const view = read(maxAgeUs)
    return view?.status === 'ready' && view.head
      ? { current: view.scope, paneTabId, signal, agent, sourceLabel: publicLabel, view }
      : null
  }

  function disconnect() {
    if (read(0)) {
      adapter.disconnect()
      stop()
      publish()
    }
  }

  function deliver({ receipt, body }: Delivery, snapshotOnly: boolean): Result {
    if (signal.aborted || receipt.grant !== grant) {
      return 'denied'
    }
    // Even a rejected body must advance the recovery bounds from the trusted callback.
    const input = snapshotOnly && !receipt.authoritative ? null : decode(body)
    const result = adapter.ingest(receipt, input, nowUs())
    const view = read(0)
    if (!view) {
      return result === 'rotate-required' ? result : 'denied'
    }
    if (result === 'applied') {
      observations++
    }
    if (observations > maxObservations || view.positions.length > maxChanges) {
      close()
      return 'rotate-required'
    }
    if (result !== 'duplicate') {
      publish()
    }
    return result
  }

  async function requestSnapshot(): Promise<Result> {
    if (!read(0) || pending) {
      return 'denied'
    }
    const request = new AbortController()
    pending = request
    const cancelled = new Promise<null>((finish) => {
      request.signal.addEventListener('abort', () => finish(null), { once: true })
    })
    let delivery: Delivery | null
    try {
      delivery = await Promise.race([transport.requestSnapshot(request.signal), cancelled])
    } catch {
      if (pending === request) {
        disconnect()
      }
      return 'denied'
    }
    if (pending !== request || !delivery) {
      return 'denied'
    }
    pending = null
    return deliver(delivery, true)
  }

  function connect() {
    if (!read(0) || stream || !transport.subscribe) {
      return false
    }
    const connection = new AbortController()
    stream = connection
    function lost() {
      if (stream === connection) {
        disconnect()
      }
    }
    try {
      transport.subscribe(
        connection.signal,
        (delivery) => {
          if (stream === connection) {
            deliver(delivery, false)
          }
        },
        lost
      )
    } catch {
      lost()
    }
    return stream === connection && !!read(0)
  }

  function subscribe(notify: () => void) {
    if (!signal.aborted) {
      listeners.add(notify)
    }
    return () => {
      listeners.delete(notify)
      queueMicrotask(() => {
        if (!listeners.size) {
          close()
        }
      })
    }
  }

  return { current, signal, read, report, subscribe, requestSnapshot, connect, disconnect, close }
}
