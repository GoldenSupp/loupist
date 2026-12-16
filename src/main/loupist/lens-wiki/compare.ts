import { isDeepStrictEqual as same } from 'node:util'
import type {
  EntityRef,
  PortableDimension,
  LensCheck,
  WorldBindingPort
} from '../../../shared/loupist/lens-wiki'
import { compareDecimals } from '../../../shared/loupist/decimal-check'
import { matches, end, read } from './checks'

export function comparePeers(
  peers: EntityRef[],
  dimensions: PortableDimension[],
  checks: LensCheck[],
  world: WorldBindingPort,
  mode: 'latest' | 'exact' = 'exact',
  now = Date.now()
) {
  return dimensions.map((dimension) => {
    if (mode === 'exact' && dimension.periodSelector.mode !== 'exact') {
      throw new Error('exact_period_required')
    }
    const selected: PortableDimension =
      mode === 'latest' ? { ...dimension, periodSelector: { mode: 'latest' } } : dimension
    const cells = peers.map((entity) => {
      const live = read(world, { entity, dimension: selected }, now)
      if (live === 'ambiguous') {
        return { entity, source: 'ambiguous' }
      }
      if (live) {
        return {
          entity,
          source: 'live',
          period: live.period,
          values: live.values,
          observedAt: live.observedAt,
          contested: live.contested,
          imported: live.imported
        }
      }
      const snapshots = checks.flatMap(({ target, lastSnapshot: s }) =>
        target.kind === 'metric' &&
        s &&
        same(target.entity, entity) &&
        matches(target.dimension, selected) &&
        (selected.periodSelector.mode === 'exact'
          ? s.period === selected.periodSelector.period
          : end(s.period) <= now)
          ? [s]
          : []
      )
      const cut = Math.max(...snapshots.map((s) => end(s.period)))
      const rows = snapshots.filter((s) => end(s.period) === cut)
      if (!rows.length) {
        return { entity, source: 'unbound' }
      }
      if (rows.some((r) => r.period !== rows[0].period)) {
        return { entity, source: 'ambiguous' }
      }
      const values = [...new Set(rows.flatMap((s) => s.values))]
      return {
        entity,
        source: 'offline',
        period: rows[0].period,
        values,
        contested:
          rows.some((s) => s.state === 'contested') ||
          values.some((v) => compareDecimals(v, values[0]) !== 0n)
      }
    })
    return {
      dimension: selected,
      cells,
      mixedPeriods: new Set(cells.map((c) => c.period).filter(Boolean)).size > 1
    }
  })
}
