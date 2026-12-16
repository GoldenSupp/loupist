import type { CitationSnapshot, PageDraft } from '../../../shared/loupist/lens-page'
import type { EntityRef } from '../../../shared/loupist/lens-wiki'
import type { LensLibrary } from './store'
import { omitUserSections } from './markdown'

const key = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
function identity(ref: EntityRef) {
  const ids = ref.identifiers
  const values = [
    `key:${key(ref.key)}`,
    ...[ref.name, ...(ref.aliases ?? [])].map((alias) => `name:${key(alias)}`)
  ]
  if (ids?.figi) {
    values.push(`figi:${ids.figi.value}`)
  }
  if (ids?.isin) {
    values.push(`isin:${key(ids.isin)}`)
  }
  if (ids?.lei) {
    values.push(`lei:${key(ids.lei)}`)
  }
  if (ids?.listing) {
    values.push(
      `ticker:${key(ids.listing.mic ?? ids.listing.exchange ?? '')}:${key(ids.listing.ticker)}`
    )
  }
  if (ids?.instrument) {
    values.push(`instrument:${ids.instrument.category}:${key(ids.instrument.symbol)}`)
  }
  return values
}

function independent(groups: string[][]) {
  const sets: Set<string>[] = []
  for (const group of groups) {
    const connected = new Set(group)
    for (let i = sets.length - 1; i >= 0; i--) {
      if (!group.some((item) => sets[i].has(item))) {
        continue
      }
      for (const other of sets[i]) {
        connected.add(other)
      }
      sets.splice(i, 1)
    }
    sets.push(connected)
  }
  return sets.length >= 2
}

function sourceKeys(item: CitationSnapshot) {
  const keys = [`quote:${key(item.quote)}`, `title:${key(item.title)}`]
  if (item.publisher) {
    keys.push(`publisher:${key(item.publisher)}`)
  }
  if (item.url) {
    const url = new URL(item.url)
    keys.push(`url:${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`)
  }
  return keys
}

export function citationRefs(body: string) {
  return [...new Set(Array.from(body.matchAll(/\[\^([a-zA-Z0-9_-]{1,96})\]/g), (m) => m[1]))]
}

export function guardEvidence(
  library: LensLibrary,
  draft: PageDraft,
  incoming: CitationSnapshot[],
  automaticMethod: boolean,
  agent: boolean
) {
  const refs = citationRefs(draft.body)
  const visible = agent
    ? citationRefs(omitUserSections(library.pages.find((page) => page.id === draft.id)?.body ?? ''))
    : undefined
  const available = new Map(
    library.citations
      .filter((item) => item.pageIds.includes(draft.id) && (!visible || visible.includes(item.id)))
      .map((item) => [item.id, item])
  )
  for (const item of incoming) {
    if (
      item.pageIds.length !== 1 ||
      item.pageIds[0] !== draft.id ||
      available.has(item.id) ||
      library.citations.some((c) => c.id === item.id)
    ) {
      throw new Error('invalid_citation')
    }
    available.set(item.id, item)
  }
  if (refs.some((id) => !available.has(id))) {
    throw new Error('missing_citation')
  }
  const evidence = [...available.values()].filter(
    (item) => refs.includes(item.id) || incoming.includes(item)
  )
  const hasGeneratedContent = new Set(
    library.revisions.filter((p) => p.updatedBy === 'agent').map((p) => p.id)
  )
  const generated = incoming.length
    ? library.pages
        .filter(
          (page) =>
            !page.restricted &&
            !page.archived &&
            (hasGeneratedContent.has(page.id) || page.kind === 'method')
        )
        .map((page) => key(omitUserSections(page.body)))
    : []
  for (const item of evidence) {
    const quote = key(item.quote)
    if (
      item.sourceType === 'wiki' ||
      item.sourceType === 'method' ||
      (incoming.includes(item) && quote && generated.some((body) => body.includes(quote)))
    ) {
      throw new Error('wiki_is_not_primary_evidence')
    }
  }
  if (!automaticMethod) {
    return
  }
  const primary = evidence.filter(
    (item) =>
      refs.includes(item.id) &&
      ['filing', 'transcript', 'dataset', 'report', 'article'].includes(item.sourceType) &&
      (item.url || item.publisher) &&
      item.origin !== 'imported_bundle' &&
      item.origin !== 'legacy'
  )
  if (!independent(draft.entities.map(identity)) || !independent(primary.map(sourceKeys))) {
    throw new Error('insufficient_independent_evidence')
  }
}
