import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import type { WorkerThreadFactory } from '../worker-threads/worker-thread-transport'
import type { Provision } from './knowledge-operations'

export function spawnReceiptWorker(directory: string, knowledge?: Provision) {
  return spawnWorkerThread(
    resolveWorkerThreadEntryPath(
      currentWorkerEntryLayout(__dirname),
      'loupist-receipts-worker-entry.js'
    ),
    { name: 'loupist-receipts', workerData: { directory, knowledge } }
  )
}

export function knowledgeReceiptWorker(directory: string, knowledge: Provision) {
  let workerLifetime: AbortController | undefined
  const factory: WorkerThreadFactory = () => {
    workerLifetime?.abort()
    const worker = spawnReceiptWorker(directory, knowledge)
    const generation = new AbortController()
    workerLifetime = generation
    worker.once('error', () => generation.abort())
    worker.once('exit', () => generation.abort())
    // Forced teardown strips exit listeners before terminating the worker.
    return {
      on: worker.on.bind(worker),
      off: worker.off.bind(worker),
      removeAllListeners: worker.removeAllListeners.bind(worker),
      postMessage: worker.postMessage.bind(worker),
      unref: worker.unref.bind(worker),
      terminate() {
        generation.abort()
        return worker.terminate()
      }
    }
  }
  return { factory, lifetime: () => workerLifetime?.signal }
}
