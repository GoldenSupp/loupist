import { createHash } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { ScriptRecord, ScriptOrigin } from '../../shared/chart-script/contracts'
import { ScriptOriginSchema } from '../../shared/chart-script/schema'
import type { StudyInstance } from '../../shared/chart-compute/model'
import type Database from '../sqlite/sync-database'
import type { Family } from './storage/protocol'
import type { Actor } from './chart-layout'
import { key, requireThat } from './contract'

const family = 'chart_scripts' satisfies Family
const scripts = lazyZodSchema(() =>
  z
    .array(
      ScriptOriginSchema.pick({ slug: true, source: true, versionHash: true, manifest: true })
        .required({ source: true })
        .extend({ author: z.enum(['agent', 'user']) })
    )
    .max(64)
)

export function scriptHash(source: string) {
  return createHash('sha256').update('study-script-v1\0').update(source).digest('hex')
}

export function scriptRecord(study: StudyInstance | undefined): ScriptRecord {
  requireThat(study?.origin.kind === 'script', 'Unknown script')
  const { slug, versionHash, source, manifest } = study.origin
  requireThat(source && scriptHash(source) === versionHash, 'Invalid script version')
  return {
    slug,
    versionHash,
    source,
    manifest,
    author: study.author === 'agent' ? 'agent' : 'user'
  }
}

export function readScripts(db: Database, scope: string) {
  const row = db
    .prepare('SELECT version,body FROM records WHERE family=? AND scope=?')
    .get(family, scope)
  const items: ScriptRecord[] = []
  if (row) {
    requireThat(row.body instanceof Uint8Array, 'Invalid script version')
    const parsed = scripts.safeParse(JSON.parse(Buffer.from(row.body).toString()))
    requireThat(parsed.success, 'Invalid script version')
    for (const item of parsed.data) {
      requireThat(scriptHash(item.source) === item.versionHash, 'Invalid script version')
      items.push(item)
    }
  }
  const find = (slug: string) => items.find((s) => s.slug === slug)
  return {
    find,
    list: () =>
      items.map(({ slug, versionHash, manifest, author }) => ({
        slug,
        versionHash,
        manifest,
        author
      })),
    get(slug: string) {
      const item = find(slug)
      requireThat(item, 'Unknown script')
      return item
    },
    write(slug: string, expectedHash: string | undefined, actor: Actor, script?: ScriptRecord) {
      const prior = find(slug)
      requireThat(prior?.versionHash === expectedHash, 'Script changed')
      if (prior && prior.versionHash === script?.versionHash) {
        return prior
      }
      requireThat(
        !prior || actor === 'user' || prior.author === 'agent',
        'User script is protected'
      )
      const next = items.filter((s) => s.slug !== slug)
      if (script) {
        next.unshift(script)
      }
      const body = Buffer.from(JSON.stringify(next))
      requireThat(next.length <= 64 && body.length <= 4 * 1024 * 1024, 'Script limit reached')
      const version = Number(row?.version ?? 0) + 1
      db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?)').run(
        family,
        scope,
        version,
        body
      )
      db.prepare('INSERT INTO changes(family,scope,version) VALUES (?,?,?)').run(
        family,
        scope,
        version
      )
      return script
    }
  }
}

export function omitScriptSource(study: StudyInstance): StudyInstance {
  if (study.origin.kind !== 'script') {
    return study
  }
  const { source: _, ...origin } = study.origin
  return { ...study, origin }
}

// Only explicit comparison needs the original program. Pins contain inert manifests and rows.
export function retainScriptVersions(db: Database, scope: string, studies: StudyInstance[]) {
  for (const study of studies) {
    if (study.origin.kind !== 'script') {
      continue
    }
    const { source, versionHash } = scriptRecord(study)
    const versionScope = key('chart-script-version', scope, versionHash)
    db.prepare('INSERT OR IGNORE INTO records VALUES (?,?,?,?)').run(
      family,
      versionScope,
      1,
      Buffer.from(source)
    )
  }
}

export function scriptVersion(db: Database, scope: string, origin: ScriptOrigin) {
  const versionScope = key('chart-script-version', scope, origin.versionHash)
  const record = db
    .prepare('SELECT body FROM records WHERE family=? AND scope=?')
    .get(family, versionScope)
  if (record?.body instanceof Uint8Array) {
    const source = Buffer.from(record.body).toString()
    if (scriptHash(source) === origin.versionHash) {
      return source
    }
  }
  return undefined
}
