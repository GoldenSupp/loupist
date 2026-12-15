// Only CC0 structured data from pinned Wikidata revisions. Terms https://www.wikidata.org/wiki/Wikidata:Licensing
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
const locales = {
  en: 'Latn',
  ko: 'Kore',
  ja: 'Jpan',
  'zh-Hans': 'Hans',
  'zh-Hant': 'Hant',
  es: 'Latn',
  de: 'Latn',
  fr: 'Latn'
}
// Independent display conventions and class terms. No exchange or identifier mapping feeds.
/** @type {Array<[number, number, Array<[number, string, string, string, string]>]>} */
const issuers = [
  [
    20718,
    2578653970,
    [
      [495372, '005930', '', 'KRW', 'ordinary'],
      [495372, '005935', '', 'KRW', 'preferred']
    ]
  ],
  [
    20800404,
    2575622906,
    [
      [82059, 'GOOG', '', 'USD', 'C'],
      [82059, 'GOOGL', '', 'USD', 'A']
    ]
  ],
  [
    217583,
    2578072685,
    [
      [13677, 'BRK.A', '', 'USD', 'A'],
      [13677, 'BRK.B', '', 'USD', 'B']
    ]
  ],
  [
    156578,
    2564546041,
    [
      [151139, 'VOW', '.DE', 'EUR', 'ordinary'],
      [151139, 'VOW3', '.DE', 'EUR', 'preferred']
    ]
  ],
  [
    53268,
    2582173424,
    [
      [217475, '7203', '.T', 'JPY', 'ordinary'],
      [13677, 'TM', '', 'USD', 'ADR']
    ]
  ],
  [
    713418,
    2582152339,
    [
      [548621, '2330', '.TW', 'TWD', 'ordinary'],
      [13677, 'TSM', '', 'USD', 'ADR']
    ]
  ],
  [
    1359568,
    2557707384,
    [
      [496672, '9988', '.HK', 'HKD', 'ordinary'],
      [13677, 'BABA', '', 'USD', 'ADR']
    ]
  ]
]
const pack = []
for (const [n, revision, classes] of issuers) {
  const id = `Q${n}`
  const url = `https://www.wikidata.org/wiki/Special:EntityData/${id}.json?revision=${revision}`
  const data = process.argv[2]
    ? JSON.parse(readFileSync(join(process.argv[2], `${id}.json`), 'utf8'))
    : await (await fetch(url)).json()
  const entity = data.entities[id]
  if (entity.lastrevid !== revision) {
    throw new Error(id)
  }
  const aliases = Object.entries(locales).flatMap(([lang, script]) => {
    const name = entity.labels[lang.toLowerCase()]?.value
    if (!name || name === 'alibaba.com') {
      return []
    }
    return [{ lang, script: /^[\x20-\x7e]+$/.test(name) ? 'Latn' : script, name }]
  })
  const listings = classes.map(([exchange, ticker, suffix, currency, terms]) => {
    const venue = `Q${exchange}`
    if (
      !entity.claims.P414.some(
        (c) =>
          c.mainsnak.datavalue?.value.id === venue &&
          c.qualifiers?.P249?.some((s) => s.datavalue?.value === ticker)
      )
    ) {
      throw new Error(ticker)
    }
    return { venue, ticker, symbol: ticker + suffix, currency, terms }
  })
  const lei = entity.claims.P1278[0].mainsnak.datavalue.value
  pack.push({ id, revision, modified: entity.modified, lei, aliases, listings })
}
const encoded = `${JSON.stringify(pack, null, 2)}\n`
const file = new URL('./data/global_issuers.v1.json', import.meta.url)
writeFileSync(file, encoded)
writeFileSync(
  new URL(`${file.href}.sha256`),
  `${createHash('sha256').update(encoded).digest('hex')}\n`
)
