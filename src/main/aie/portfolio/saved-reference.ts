import { profileStorage } from '../../loupist/storage/client'
import { watchlist } from '../asset-watchlist'
import { sameAssetSelection } from '../../../shared/asset-selection'
import type { PublicReference } from '../../../shared/portfolio/saved'
import { catalogFor } from '../../loupist/watchlist/catalog'
import { requireThat } from '../contract'

export function publicReferences(
  directory: string,
  scope: string,
  signal: AbortSignal,
  current: () => boolean
) {
  async function list() {
    requireThat(current(), 'denied')
    const assets = catalogFor(directory)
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
    }
  }

  async function verify(references: PublicReference[]) {
    requireThat(current() && references.every((ref) => ref.selection.scope === scope), 'denied')
    const choices = await list()
    const guard = { family: 'watch' as const, scope }
    const { version, body } = await profileStorage(directory).read(guard, current)
    requireThat(body, 'stale')
    const saved = watchlist.parse(JSON.parse(body.toString()))
    for (const reference of references) {
      const fresh = choices.find((item) => item.rowId === reference.rowId)
      const row = saved.rows.find((item) => item.id === reference.rowId)
      requireThat(
        fresh &&
          sameAssetSelection(fresh.selection, reference.selection) &&
          row?.reference?.digest === reference.selection.revision &&
          row.reference.figi === reference.selection.id,
        'stale'
      )
    }
    return { ...guard, version }
  }
  return { list, verify }
}
