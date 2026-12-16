import type { LensWork } from '../lens-wiki/worker'
import { captureActiveRpcCall } from '../../runtime/rpc/callers/active-call'
import { WorkerThreadRequestQueue } from '../../worker-threads/worker-thread-request-queue'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import type { WorkerThreadFactory } from '../../worker-threads/worker-thread-transport'
import type { ChartRequest } from '../../../shared/rpc-contract/chart-params'
import type { Request, Reply, Operation, Row, BooksOperation } from './protocol'

const stores = new Map<string, StorageClient>()
export function profileStorage(directory: string, factory?: WorkerThreadFactory) {
  const existing = stores.get(directory)
  if (existing) {
    return existing
  }
  const client = new StorageClient(
    factory ??
      (() =>
        spawnWorkerThread(
          resolveWorkerThreadEntryPath(
            currentWorkerEntryLayout(__dirname),
            'loupist-worker-entry.js'
          ),
          { name: 'loupist-storage', workerData: { directory } }
        ))
  )
  stores.set(directory, client)
  return client
}
export async function retireStorage(directory: string) {
  const client = stores.get(directory)
  stores.delete(directory)
  await client?.close()
}
export class StorageClient {
  private policies = new Map<number, () => boolean>()
  private queue: WorkerThreadRequestQueue<Request, Reply>
  private lifetime = new AbortController()
  constructor(factory: WorkerThreadFactory) {
    this.queue = new WorkerThreadRequestQueue({
      isProgress: (message) => {
        if (!('verdict' in message) || !(message.verdict instanceof Int32Array)) {
          return false
        }
        const { id, verdict } = message
        let answer = -1
        try {
          if (this.policies.get(id)?.()) {
            answer = 1
          }
        } catch {
          answer = -1
        }
        Atomics.store(verdict, 0, answer)
        Atomics.notify(verdict, 0)
        return true
      },
      factory,
      idleTeardownMs: 60000,
      maxConsecutiveDeaths: 2,
      queueCap: { maxQueuedCalls: 128, describeFull: () => 'Storage busy' },
      awaitRetirement: true,
      onUnavailable: () => {},
      createUnavailableError: () => new Error('Storage unavailable'),
      describeTimeout: () => 'Storage timeout',
      describeExit: () => 'Storage worker exited',
      describeCrashLoop: () => 'Storage unavailable'
    })
  }
  private async call(operation: Operation, authorize: () => boolean, signal?: AbortSignal) {
    // Worker callbacks may run in the RPC context that first started the shared worker.
    const withCaller = captureActiveRpcCall()
    const current = () => withCaller(authorize)
    const stop = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
    stop.throwIfAborted()
    const cancelled = new Int32Array(new SharedArrayBuffer(4))
    let ticket: number | undefined
    const cancel = () => Atomics.store(cancelled, 0, 1)
    stop.addEventListener('abort', cancel, { once: true })
    try {
      const result = await this.queue.dispatch(
        (id) => {
          if (!current() || stop.aborted) {
            throw new Error('denied')
          }
          ticket = id
          this.policies.set(id, () => !stop.aborted && current())
          return { ...operation, id, cancelled }
        },
        30000,
        stop,
        undefined,
        true
      )
      if (!current() || stop.aborted) {
        throw new Error('denied')
      }
      if (result.error) {
        throw new Error(result.error)
      }
      return result
    } finally {
      if (ticket !== undefined) {
        this.policies.delete(ticket)
      }
      cancel()
      stop.removeEventListener('abort', cancel)
    }
  }
  async lens(work: LensWork, current: () => boolean, signal: AbortSignal) {
    return (await this.call({ op: 'lens', work }, current, signal)).lens
  }
  async programWorkspaces(current: () => boolean) {
    return (await this.call({ op: 'programWorkspaces' }, current)).workspaces ?? []
  }
  async books(
    scope: string,
    request: BooksOperation['request'],
    policy: BooksOperation['policy'],
    current: () => boolean,
    signal: AbortSignal
  ) {
    const { books } = await this.call({ op: 'books', scope, request, policy }, current, signal)
    if (!books) {
      throw new Error('Storage unavailable')
    }
    return books
  }
  async chart(
    scope: string,
    request: ChartRequest,
    author: 'user' | 'agent',
    current: () => boolean,
    legacyScope?: string
  ) {
    const { chart } = await this.call({ op: 'chart', scope, request, author, legacyScope }, current)
    if (!chart) {
      throw new Error('Chart unavailable')
    }
    return chart
  }
  async read(row: Row, current: () => boolean, legacy?: () => Promise<Buffer | null>) {
    const result = await this.call({ ...row, op: 'read' }, current)
    if (!result.row) {
      throw new Error('Storage unavailable')
    }
    const { version, body } = result.row
    if (version === 0 && legacy) {
      const prior = await legacy()
      if (prior) {
        return this.write(row, 0, prior, current, { legacy: true })
      }
    }
    return { version, body: body && Buffer.from(body) }
  }
  async write(
    row: Row,
    expected: number,
    body: Buffer,
    current: () => boolean,
    opts?: { legacy?: boolean; signal?: AbortSignal; guard?: Row & { version: number } }
  ) {
    const result = await this.call(
      { ...row, op: 'write', expected, body, legacy: opts?.legacy, guard: opts?.guard },
      current,
      opts?.signal
    )
    if (!result.row) {
      throw new Error('Storage unavailable')
    }
    return { version: result.row.version, body }
  }
  async close() {
    this.lifetime.abort()
    try {
      await this.queue.dispatch(
        (id) => ({ id, op: 'close' }),
        30000,
        undefined,
        undefined,
        false,
        true
      )
    } catch (error) {
      // An idle worker can retire before the final close request.
      if (!(error instanceof Error) || error.message !== 'Worker is not running') {
        throw error
      }
    } finally {
      this.queue.dispose()
      await this.queue.retired()
    }
  }
}
