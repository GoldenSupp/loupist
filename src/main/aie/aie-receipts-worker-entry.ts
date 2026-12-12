import { chmod, lstat, mkdir, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { hardenWindowsCredentialPath } from '../../shared/secure-storage/windows-credential-file-io'
import { installWorkerSendLedger } from '../worker-threads/worker-send-ledger'
import { applyReceiptRequest } from './receipts'
import { WorkerReceipts } from './lens/worker-receipts'
import { openAfterCreation } from './sqlite-format'
import type { OwnerRequest, ReceiptReply } from './receipt-operations'
import { requireThat } from './contract'
import { KnowledgeFailure } from './knowledge-boundary'
import { createKnowledgeWorker } from './knowledge-worker'
import { applyEvent } from './event-receipts'
import { runSaved } from './portfolio/saved-store'
import type { Provision } from './knowledge-operations'

installWorkerSendLedger('orca-aie-receipts')

async function openExecutionReceipts(directory: string) {
  const base = join(directory, 'aie')
  await mkdir(base, { recursive: true, mode: 0o700 })
  const folder = await lstat(base)
  requireThat(folder.isDirectory(), 'unavailable')
  if (process.platform === 'win32') {
    requireThat(await hardenWindowsCredentialPath(base, true), 'unavailable')
  } else if ((folder.mode & 0o7777) !== 0o700) {
    await chmod(base, 0o700)
  }
  const path = join(base, 'execution-v1.sqlite')
  try {
    const file = await open(path, 'wx', 0o600)
    await file.close()
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
  const file = await lstat(path)
  requireThat(file.isFile() && file.nlink === 1, 'unavailable')
  if (process.platform === 'win32') {
    requireThat(await hardenWindowsCredentialPath(path, false), 'unavailable')
  } else if ((file.mode & 0o7777) !== 0o600) {
    await chmod(path, 0o600)
  }
  return openAfterCreation(path, () => new WorkerReceipts(path))
}

async function knowledgePath(directory: string) {
  const path = join(directory, 'aie', 'knowledge-v1.sqlite')
  const file = await lstat(path)
  requireThat(
    file.isFile() && file.nlink === 1 && file.size > 0 && (await realpath(path)) === path,
    'unavailable'
  )
  if (process.platform === 'win32') {
    requireThat(await hardenWindowsCredentialPath(path, false), 'unavailable')
  } else {
    const uid = process.getuid?.()
    requireThat(file.uid === uid && (file.mode & 0o7777) === 0o600, 'unavailable')
    for (const suffix of ['-journal', '-wal', '-shm']) {
      const sidecar = await lstat(path + suffix).catch((error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return undefined
        }
        throw error
      })
      requireThat(
        !sidecar ||
          (sidecar.uid === uid &&
            sidecar.isFile() &&
            sidecar.nlink === 1 &&
            (sidecar.mode & 0o7777) === 0o600),
        'unavailable'
      )
    }
  }
  return path
}

function safeFailure(error: unknown) {
  if (
    error instanceof KnowledgeFailure ||
    (error instanceof Error && ['denied', 'conflict', 'stale'].includes(error.message))
  ) {
    return error.message
  }
  return 'unavailable'
}

const port = parentPort
if (port) {
  const { directory, knowledge }: { directory: string; knowledge?: Provision } = workerData
  let owner: Promise<WorkerReceipts> | undefined
  let binding: ReturnType<typeof createKnowledgeWorker> | undefined
  let closing: Promise<void> | undefined
  let pending: Promise<unknown> | undefined

  async function retire() {
    try {
      await binding?.close()
      await pending?.catch(() => {})
    } finally {
      const store = await owner
      store?.close()
    }
  }

  port.on('message', async (request: OwnerRequest) => {
    const { id } = request
    let reply: ReceiptReply
    try {
      if ('close' in request) {
        closing ??= retire()
        await closing
        reply = { id, closed: true }
      } else if ('saved' in request) {
        requireThat(!closing && !pending, 'unavailable')
        const current = () => {
          if (closing || Atomics.load(request.revoked, 0)) {
            return false
          }
          const verdict = new Int32Array(new SharedArrayBuffer(4))
          port.postMessage({
            id,
            permission: { kind: request.saved.commit ? 'write' : 'read' },
            verdict
          })
          Atomics.wait(verdict, 0, 0, 2000)
          return Atomics.load(verdict, 0) === 1 && !Atomics.load(request.revoked, 0)
        }
        const turn = runSaved(directory, request.saved, current)
        pending = turn
        try {
          reply = { id, saved: await turn }
        } finally {
          pending = undefined
        }
      } else {
        requireThat(!closing && !pending, 'unavailable')
        owner ??= openExecutionReceipts(directory).catch((error) => {
          owner = undefined
          throw error
        })
        const store = await owner
        requireThat(!closing, 'unavailable')
        if ('event' in request) {
          const { event } = request
          let result: ReceiptReply | undefined
          const turn = runSaved(
            directory,
            { scope: event.scope },
            () => !closing,
            (book) => {
              requireThat(
                book.revision === event.revision &&
                  ('holding' in event || book.rows.length > 0) &&
                  book.rows.length === event.positions,
                'stale'
              )
              const verdict = new Int32Array(new SharedArrayBuffer(4))
              port.postMessage({ id, permission: { kind: 'write' }, verdict })
              Atomics.wait(verdict, 0, 0, 2000)
              requireThat(!closing && Atomics.load(verdict, 0) === 1, 'denied')
              result = { id, event: applyEvent(store, event) }
            }
          )
          pending = turn
          try {
            await turn
            requireThat(result, 'unavailable')
            reply = result
          } finally {
            pending = undefined
          }
        } else if ('knowledge' in request) {
          requireThat(knowledge, 'unavailable')
          binding ??= createKnowledgeWorker(
            store,
            directory,
            knowledge,
            () => knowledgePath(directory),
            (message) => port.postMessage(message)
          )
          const turn = binding.run(request)
          pending = turn
          try {
            reply = { id, knowledge: await turn }
          } finally {
            pending = undefined
          }
        } else {
          reply = { id, value: applyReceiptRequest(store, request) }
        }
      }
    } catch (error) {
      reply = {
        id,
        error:
          'knowledge' in request || 'saved' in request || 'event' in request
            ? safeFailure(error)
            : error instanceof Error
              ? error.message
              : 'unavailable'
      }
    }
    port.postMessage(reply)
  })
  port.once('close', () => {
    closing ??= retire()
    void closing.catch(() => {})
  })
}
