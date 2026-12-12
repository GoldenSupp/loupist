import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { sameAssetSelection } from '../../../shared/asset-selection'
import type { PublicReference } from '../../../shared/portfolio/saved'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import { createAssetProfile } from '../asset-session'
import { requireThat } from '../contract'

export function publicReferences(
  directory: string,
  scope: string,
  signal: AbortSignal,
  current: () => boolean
) {
  async function list() {
    requireThat(current(), 'denied')
    const assets = createAssetProfile(directory, () =>
      spawnWorkerThread(
        resolveWorkerThreadEntryPath(
          currentWorkerEntryLayout(__dirname),
          'asset-cache-worker-entry.js'
        ),
        { name: 'orca-asset-cache', workerData: { directory } }
      )
    )
    const lifetime = new AbortController()
    try {
      const session = assets.connect({
        scope,
        signal: AbortSignal.any([signal, lifetime.signal]),
        current,
        close: () => lifetime.abort()
      })
      requireThat(session, 'denied')
      const result = await session.request({ action: 'read', grantId: session.grantId })
      requireThat(current() && result?.action === 'list', 'denied')
      return result.entries.flatMap(({ id: rowId, selection, status }) =>
        status === 'current' &&
        selection?.source === 'openfigi' &&
        selection.scope === scope &&
        !selection.stale
          ? [{ rowId, selection }]
          : []
      )
    } finally {
      lifetime.abort()
      await assets.close()
    }
  }

  async function verify<T>(reference: PublicReference, commit: () => Promise<T>) {
    requireThat(current() && reference.selection.scope === scope, 'denied')
    const path = join(directory, 'aie-watchlists', `${scope}.json`)
    const stamp = async () => {
      const stat = await lstat(path, { bigint: true })
      requireThat(stat.isFile() && stat.nlink === 1n, 'denied')
      return [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join(':')
    }
    const before = await stamp()
    const fresh = (await list()).filter((item) => item.rowId === reference.rowId)
    requireThat(
      fresh.length === 1 && sameAssetSelection(fresh[0].selection, reference.selection),
      'stale'
    )
    // Keep a withdrawal from racing the portfolio write after the asset host releases its read lock.
    return withFileTransactionLock(path, async () => {
      requireThat((await stamp()) === before && current(), 'stale')
      return commit()
    })
  }
  return { list, verify }
}
