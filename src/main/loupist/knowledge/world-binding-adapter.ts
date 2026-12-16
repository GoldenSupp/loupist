import type {
  BoundEntity,
  BoundObservation,
  EntityRef,
  PortableDimension,
  WorldBindingPort
} from '../../../shared/loupist/lens-wiki'
import type { ImportedWorld } from './world-exchange'
import type { WorldSubject } from './world-binding-snapshot'

type Identifiers = NonNullable<EntityRef['identifiers']>
const precedence: (keyof Identifiers)[][] = [['figi'], ['isin', 'lei'], ['listing'], ['instrument']]

function venue(a: NonNullable<Identifiers['listing']>, b: NonNullable<Identifiers['listing']>) {
  return a.mic && b.mic
    ? a.mic.toUpperCase() === b.mic.toUpperCase()
    : !!a.exchange && a.exchange === b.exchange
}
function exact(a: Identifiers, b: Identifiers, method: keyof Identifiers) {
  switch (method) {
    case 'figi':
      return !!a.figi && a.figi.value === b.figi?.value && a.figi.level === b.figi.level
    case 'isin':
    case 'lei':
      return !!a[method] && a[method].toUpperCase() === b[method]?.toUpperCase()
    case 'listing': {
      const x = a.listing,
        y = b.listing
      return (
        !!x &&
        !!y &&
        venue(x, y) &&
        x.ticker === y.ticker &&
        (!x.shareClass || x.shareClass === y.shareClass) &&
        (!x.currency || x.currency === y.currency)
      )
    }
    case 'instrument': {
      const x = a.instrument,
        y = b.instrument
      return (
        !!x &&
        !!y &&
        x.category === y.category &&
        x.symbol === y.symbol &&
        x.network === y.network &&
        x.contract === y.contract &&
        (!x.contract || !!x.network)
      )
    }
  }
}

function aliases(ref: EntityRef) {
  const { listing, instrument } = ref.identifiers ?? {}
  return [ref.name, ...(ref.aliases ?? [])]
    .filter((name) => name !== listing?.ticker && name !== instrument?.symbol)
    .map((name) => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' '))
    .filter(Boolean)
}

function importedSubjects(world: ImportedWorld) {
  const index = new Map<string, WorldSubject>()
  for (const ref of world.entities) {
    index.set(ref.key, {
      localWorldId: `import:${world.sha256}:${ref.key}`,
      ref,
      observations: []
    })
  }
  for (const row of world.observations) {
    const { periodSelector: period } = row.dimension
    if (period.mode !== 'exact') {
      throw new Error('invalid_period')
    }
    index.get(row.from)!.observations.push({
      imported: true,
      restricted: true,
      sourceTitle: row.title,
      url: row.url,
      excerpt: row.excerpt,
      dimension: row.dimension,
      period: period.period,
      observedAt: row.recordedAt,
      value: row.value,
      contested: false
    })
  }
  return [...index.values()]
}

export class WorldBindingAdapter implements WorldBindingPort {
  private readonly subjects: Map<string, WorldSubject>

  constructor(native: WorldSubject[], imports: ImportedWorld[] = []) {
    const subjects = [...native, ...imports.flatMap(importedSubjects)]
    this.subjects = new Map(subjects.map((row) => [row.localWorldId, row]))
    if (this.subjects.size !== subjects.length) {
      throw new Error('duplicate_world_id')
    }
  }

  toSnapshot(): [WorldSubject[]] {
    return [[...this.subjects.values()]]
  }

  resolveEntity(ref: EntityRef): BoundEntity {
    const ids = ref.identifiers ?? {}
    const rows = [...this.subjects.values()]
    const keys = precedence.flat().filter((k) => ids[k])
    const display = ({ localWorldId, ref }: WorldSubject) => ({
      localWorldId,
      displayLabel: ref.name
    })
    for (const tier of precedence) {
      const methods = tier.filter((k) => ids[k])
      if (!methods.length) {
        continue
      }
      const matches = rows.filter(({ ref }) =>
        methods.some((k) => exact(ids, ref.identifiers ?? {}, k))
      )
      if (matches.length > 1) {
        return { status: 'ambiguous', candidates: matches.map(display) }
      }
      if (matches.length) {
        const first = matches[0]
        const target = first.ref.identifiers!
        if (keys.some((k) => target[k] && !exact(ids, target, k))) {
          return { status: 'unbound' }
        }
        return {
          status: 'bound',
          ...display(first),
          matchedBy: methods.find((k) => exact(ids, target, k))!
        }
      }
    }
    if (keys.length) {
      return { status: 'unbound' }
    }
    const names = new Set(aliases(ref))
    const matches = rows.filter(({ ref }) => aliases(ref).some((s) => names.has(s)))
    if (matches.length > 1) {
      return { status: 'ambiguous', candidates: matches.map(display) }
    }
    if (!matches.length) {
      return { status: 'unbound' }
    }
    return { status: 'bound', ...display(matches[0]), matchedBy: 'alias' }
  }

  getObservations(localWorldId: string, d?: PortableDimension): BoundObservation[] {
    const rows = this.subjects.get(localWorldId)?.observations ?? []
    if (!d) {
      return rows
    }
    return rows.filter(
      ({ dimension: m, period }) =>
        d.metric === m.metric &&
        d.unit === m.unit &&
        d.currency === m.currency &&
        (d.basis === undefined || d.basis === m.basis) &&
        (d.measurementScope === undefined || d.measurementScope === m.measurementScope) &&
        (d.shareClass === undefined || d.shareClass === (m.shareClass ?? null)) &&
        (d.periodSelector.mode === 'latest' || d.periodSelector.period === period)
    )
  }
}
