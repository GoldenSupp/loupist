import { chmod, lstat, mkdir, open } from 'node:fs/promises'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { hardenWindowsCredentialPath } from '../../shared/secure-storage/windows-credential-file-io'
import { installWorkerSendLedger } from '../worker-threads/worker-send-ledger'
import { Receipts, applyReceiptRequest } from './receipts'
import type { OwnerRequest, ReceiptReply } from './receipt-operations'
import { requireThat } from './contract'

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
  return new Receipts(path)
}

const port = parentPort
if (port) {
  let owner: Promise<Receipts> | undefined
  port.on('message', async (request: OwnerRequest) => {
    const { id } = request
    let reply: ReceiptReply
    try {
      if ('close' in request) {
        const current = owner
        owner = undefined
        const store = await current
        store?.close()
        reply = { id, closed: true }
      } else {
        owner ??= openExecutionReceipts(workerData.directory).catch((error) => {
          owner = undefined
          throw error
        })
        reply = { id, value: applyReceiptRequest(await owner, request) }
      }
    } catch (error) {
      reply = { id, error: error instanceof Error ? error.message : 'unavailable' }
    }
    port.postMessage(reply)
  })
  port.once('close', () => {
    void owner?.then(
      (store) => store.close(),
      () => {}
    )
  })
}
