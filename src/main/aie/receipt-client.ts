import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { WorkerThreadRequestQueue } from '../worker-threads/worker-thread-request-queue'
import type { WorkerThreadFactory } from '../worker-threads/worker-thread-transport'
import type { ReceiptReply, ReceiptRequest, OwnerRequest } from './receipt-operations'

function spawn(directory: string) {
  return spawnWorkerThread(
    resolveWorkerThreadEntryPath(
      currentWorkerEntryLayout(__dirname),
      'aie-receipts-worker-entry.js'
    ),
    { name: 'orca-aie-receipts', workerData: { directory } }
  )
}

export class ReceiptClient {
  private readonly queue: WorkerThreadRequestQueue<OwnerRequest, ReceiptReply>
  private readonly lifetime = new AbortController()
  private closing?: Promise<void>

  constructor(directory: string, factory: WorkerThreadFactory = () => spawn(directory)) {
    this.queue = new WorkerThreadRequestQueue({
      factory,
      idleTeardownMs: 60_000,
      maxConsecutiveDeaths: 2,
      queueCap: { maxQueuedCalls: 256, describeFull: () => 'unavailable' },
      awaitRetirement: true,
      onUnavailable: () => {},
      createUnavailableError: () => new Error('unavailable'),
      describeTimeout: () => 'Receipt database timed out',
      describeExit: (code) => `Receipt worker exited (${code})`,
      describeCrashLoop: () => 'Receipt worker unavailable'
    })
  }

  check() {
    this.lifetime.signal.throwIfAborted()
  }

  async request(
    { beforeDispatch, ...input }: Omit<ReceiptRequest, 'id'> & { beforeDispatch?: () => void },
    signal?: AbortSignal
  ) {
    this.check()
    const active = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
    // Once dispatched, a write may already have committed. Never retry it on a lost reply.
    const reply = await this.queue.dispatch(
      (id) => ({ ...input, id }),
      30_000,
      active,
      undefined,
      true,
      false,
      beforeDispatch
    )
    active.throwIfAborted()
    if (!('value' in reply)) {
      throw new Error('error' in reply ? reply.error : 'unavailable')
    }
    return reply.value
  }

  close() {
    this.closing ??= this.drain()
    return this.closing
  }

  private async drain() {
    this.lifetime.abort(new Error('unavailable'))
    try {
      // Invalidation drops queued turns. Let the active transaction settle before closing its handle.
      await this.queue.dispatch(
        (id) => ({ id, close: true }),
        30_000,
        undefined,
        undefined,
        false,
        true
      )
    } catch {
      // An idle or failed worker may already have exited.
    } finally {
      this.queue.dispose()
      await this.queue.retired()
    }
  }
}

const profiles = new Map<string, ReceiptClient>()

export function profileReceipts(directory: string) {
  let owner = profiles.get(directory)
  if (!owner) {
    owner = new ReceiptClient(directory)
    profiles.set(directory, owner)
  }
  return owner
}

export async function closeProfileReceipts(directory: string) {
  const owner = profiles.get(directory)
  if (owner) {
    await owner.close()
    if (profiles.get(directory) === owner) {
      profiles.delete(directory)
    }
  }
}
