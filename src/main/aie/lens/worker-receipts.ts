import { isMainThread } from 'node:worker_threads'
import type Database from '../../sqlite/sync-database'
import { requireThat } from '../contract'
import { Receipts } from '../receipts'
import { localWatch } from './local-watch'

export class WorkerReceipts extends Receipts {
  constructor(path: string) {
    requireThat(!isMainThread, 'worker_required')
    super(path)
  }

  // Opening execution receipts alone must never provision a ledger or start a watch.
  bindLocalWatch(db: Database, ledgerId: string, mode: 'create' | 'existing') {
    return localWatch(this, db, ledgerId, mode)
  }
}
