import metrics from '../../../../crates/loupist-knowledge/data/financial_metrics.v1.json' with { type: 'json' }
import issuers from '../../../../crates/loupist-knowledge/data/global_issuers.v1.json' with { type: 'json' }
import units from '../../../../crates/loupist-knowledge/data/number_scales_units.v1.json' with { type: 'json' }
import terms from '../../../../crates/loupist-knowledge/data/world_literals.v1.json' with { type: 'json' }
import type { WorldFact } from '../../../shared/world-editor'

const numericTickers = new Set(
  issuers.flatMap((i) => i.listings.map((l) => l.ticker)).filter((s) => /^\d+$/.test(s))
)
const words = new Set(
  [
    ...Object.values(terms),
    ...Object.values(units.scales).flatMap((scales) => Object.keys(scales)),
    ...Object.values(units.units).flat()
  ].flatMap((s) => s.split(/[^\p{Alphabetic}]+/u))
)
const metricNames = new Set(
  Object.values(metrics)
    .flat()
    .map((s) => subjectWords(normalize(s)))
)

function subjectWords(name: string) {
  // East Asian magnitudes join the unit without a space, e.g. 조원, 億円 or 万股.
  return name
    .split(/[^\p{Alphabetic}]+/u)
    .map((part) => part.replace(/^[백천만억조佰仟百千万萬亿億兆]+/u, ''))
    .filter((word) => word && !words.has(word) && !name.includes(`${word}$`))
    .join(' ')
}

function entity(name: string) {
  if (!/\p{N}/u.test(name)) {
    return /\p{L}/u.test(name)
  }
  if (
    name === '3m' ||
    /^[bkm]\d+$/.test(name) ||
    /^0\d{3,5}$/.test(name) ||
    numericTickers.has(name)
  ) {
    return true
  }
  const subject = subjectWords(name)
  return !!subject && !metricNames.has(subject)
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
}

function mentioned(text: string, name: string) {
  const word = /[\p{Script=Latin}0-9]/u
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (word.test(name[0]) && word.test(text[at - 1] ?? '')) {
      continue
    }
    if (word.test(name.at(-1) ?? '') && word.test(text[at + name.length] ?? '')) {
      continue
    }
    return true
  }
  return false
}

type Relationship = Pick<WorldFact, 'from' | 'relation' | 'to'>

export function validRelationship(labels: Relationship) {
  const from = normalize(labels.from)
  const to = normalize(labels.to)
  const relation = normalize(labels.relation)
  return from !== to && entity(from) && entity(to) && /\p{L}/u.test(relation) && entity(relation)
}

export function mentionsEndpoints(selected: string, labels: Relationship) {
  const passage = normalize(selected)
  return mentioned(passage, normalize(labels.from)) && mentioned(passage, normalize(labels.to))
}
