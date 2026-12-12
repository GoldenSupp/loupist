import { createHash } from 'node:crypto'
import { isMap, isScalar, isSeq, parseDocument } from 'yaml'
import { vaultPath, type VaultRoute } from './vault'

export function structure(text: string) {
  const front = /^\uFEFF?---\r?\n([\s\S]{0,4096}?)\r?\n---(?:\r?\n|$)/.exec(text)
  const properties: string[] = []
  const tags = new Set<string>()
  if (front) {
    const doc = parseDocument(front[1], { schema: 'failsafe', logLevel: 'silent' })
    if (!doc.errors.length && isMap(doc.contents)) {
      for (const { key, value } of doc.contents.items) {
        if (!isScalar(key) || typeof key.value !== 'string') {
          continue
        }
        properties.push(key.value.slice(0, 64))
        if (key.value !== 'tags') {
          continue
        }
        for (const tag of isSeq(value) ? value.items : [value]) {
          if (isScalar(tag) && typeof tag.value === 'string') {
            tags.add(tag.value.replace(/^#/, '').slice(0, 64))
          }
        }
      }
    }
  }
  const body = text.slice(front?.[0].length ?? 0)
  for (const match of body.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]{1,64})/gu)) {
    tags.add(match[1])
  }
  return {
    properties: properties.slice(0, 8),
    tags: [...tags].slice(0, 8),
    wikilinks: [...body.matchAll(/\[\[[^\]\r\n]{1,256}\]\]/g)].length
  }
}

export function citation(
  route: VaultRoute,
  name: string,
  text: string,
  line: number,
  endLine = line
) {
  return {
    source: route.source,
    route: route.id,
    path: vaultPath(route, name),
    line,
    endLine,
    sha256: createHash('sha256').update(text).digest('hex'),
    observedAt: new Date().toISOString()
  }
}
