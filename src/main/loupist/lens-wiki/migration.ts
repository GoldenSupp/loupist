import { resolution } from '../knowledge-boundary'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { citationSnapshot, lensPage, evolutionEntry } from '../../../shared/loupist/lens-page'
import { lensCheck } from '../../../shared/loupist/lens-wiki'
import { reviewedQuantity } from './legacy-quantity'
import { key, requireThat } from '../contract'
import Database from '../../sqlite/sync-database'
import { pinKnowledgeFile } from '../knowledge-files'
import { requireLayout } from '../knowledge-provision'
import { legacyChange, replayLegacy, type LegacyChange } from './legacy-history'
import { digest } from './files'
import type { LensLibrary } from './store'

export type LegacyScope = { scope: string; viewer: string; destination: string }

export function legacyDatabase(directory: string) {
  const path = join(directory, 'loupist', 'knowledge-v1.sqlite')
  return existsSync(path) ? path : undefined
}

export function legacyLens(directory: string, owner: LegacyScope) {
  const path = legacyDatabase(directory)
  if (!path) {
    return
  }
  const lease = pinKnowledgeFile(path)
  try {
    const db = new Database(path, { readonly: true, fileMustExist: true })
    try {
      db.exec('PRAGMA trusted_schema=OFF; BEGIN')
      if (requireLayout(db) !== 5) {
        return
      }
      const { scope, viewer, destination } = owner
      const head = db
        .prepare(`SELECT h.seq,h.epoch,c.document FROM world_head h
 JOIN scope_access a USING(scope,viewer)
 JOIN config c ON c.scope=h.scope AND c.revision=h.config_revision
 WHERE h.destination=? AND h.view='lens' AND h.scope=? AND h.viewer=?
 AND a.enabled=1 AND a.epoch=h.epoch AND a.epoch>0
 AND h.config_revision=(SELECT MAX(revision) FROM config WHERE scope=h.scope)`)
        .get(destination, scope, viewer)
      if (
        !head ||
        typeof head.document !== 'string' ||
        JSON.parse(head.document).settings === 'off'
      ) {
        return
      }
      const config = resolution.shape.document.parse(JSON.parse(head.document))
      if (config.settings === 'off' || config.pins.length) {
        return
      }
      const pin = db.prepare(`SELECT p.payload FROM binding b
 JOIN route_access a USING(scope,route,generation)
 JOIN acquisition q USING(scope,route,viewer,epoch)
 JOIN passage p USING(object_key)
 WHERE b.scope=? AND b.route=? AND b.generation=1 AND b.source=?
 AND a.scope_epoch=? AND a.viewer=? AND a.enabled=1 AND a.epoch=1 AND p.digest=? AND q.object_key=?
 AND (SELECT count(*) FROM route_access WHERE scope=b.scope AND route=b.route)=1
 AND (SELECT count(*) FROM acquisition WHERE scope=b.scope AND route=b.route)=1`)
      const rows: string[] = []
      const changes: LegacyChange[] = []
      for (const row of db
        .prepare('SELECT seq,body,checksum FROM world_revision WHERE destination=? ORDER BY seq')
        .iterate(destination)) {
        requireThat(
          row.seq === rows.length + 1 &&
            typeof row.body === 'string' &&
            digest(row.body) === row.checksum,
          'invalid_legacy_lens'
        )
        const change = legacyChange.parse(JSON.parse(row.body))
        if (change.edit.op === 'save') {
          const p = change.pin
          requireThat(p && p.grantEpoch === '1', 'denied')
          if (
            p.binding !==
            digest(
              JSON.stringify([
                'aie.knowledge.v1',
                'binding',
                [scope, p.routeId, 1, p.object.sourceId]
              ])
            )
          ) {
            return
          }
          const evidence = pin.get(
            scope,
            p.routeId,
            p.object.sourceId,
            head.epoch,
            viewer,
            p.digest,
            JSON.stringify([JSON.parse(scope).hostId, p.object])
          )
          if (
            !(evidence?.payload instanceof Uint8Array) ||
            !Buffer.from(evidence.payload).equals(Buffer.from(change.edit.source))
          ) {
            return
          }
        }
        rows.push(row.body)
        changes.push(change)
      }
      requireThat(rows.length === head.seq, 'invalid_legacy_lens')
      lease.check()
      return { rows, changes, records: replayLegacy(destination, viewer, changes) }
    } finally {
      db.close()
    }
  } finally {
    lease.close()
  }
}

export function migrateLegacy(lib: LensLibrary, legacy: ReturnType<typeof legacyLens>) {
  const redirects = new Map<string, string>()
  if (!legacy) {
    return redirects
  }
  const { rows, changes, records } = legacy
  const prior = lib.legacy ?? []
  requireThat(
    prior.every((row, i) => rows[i] === row),
    'legacy_history_changed'
  )
  for (const [index, { edit, recordedAt, pin }] of changes.entries()) {
    const revision = edit.op === 'save' ? pin?.object.revision : edit.revisionId
    const record = revision && records.get(revision)
    requireThat(record && revision, 'invalid_legacy_lens')
    const computation = key('lens.computation', record.root)
    const id = `thesis/migrated-${computation}`
    redirects.set(revision, id)
    redirects.set(computation, id)
    if (index < prior.length) {
      continue
    }
    const head = lib.pages.find((p) => p.id === id)
    requireThat(!head || head.updatedBy === 'legacy', 'conflict')
    const version = (head?.revision ?? 0) + 1
    let page
    const citationIds: string[] = []
    if (edit.op === 'save') {
      const { from, title, source, start, end, relation, to, lens } = edit
      const entity = { key: 'subject', name: from }
      const citation = `legacy-${revision}`
      citationIds.push(citation)
      lib.citations.push(
        citationSnapshot.parse({
          id: citation,
          pageIds: [id],
          title,
          sourceType: 'note',
          origin: 'legacy',
          capturedAt: recordedAt,
          quote: source
        })
      )
      const value = source.slice(start, end)
      const body = [
        `${from} · ${relation} · ${to}`,
        `> ${source.replaceAll('\n', '\n> ')} [^${citation}]`,
        `${lens.measurement} · ${value} ${lens.unit}`,
        JSON.stringify(lens)
      ].join('\n\n')
      page = lensPage.parse({
        id,
        kind: 'thesis',
        title,
        body,
        revision: version,
        entities: [entity],
        updatedBy: 'legacy',
        updatedAt: recordedAt,
        restricted: true,
        archived: !edit.available
      })
      for (const [role, condition] of [
        ['support', lens.support],
        ['counter', lens.counter]
      ] as const) {
        if (!condition) {
          continue
        }
        const check = lensCheck.safeParse({
          id: `${role}-${revision}`,
          pageId: id,
          label: `${lens.measurement} ${condition}`,
          createdAt: recordedAt,
          createdBy: 'user',
          enabled: false,
          target: {
            kind: 'metric',
            entity,
            dimension: {
              metric: lens.measurement,
              unit: lens.unit,
              periodSelector: { mode: 'exact', period: 'legacy' }
            }
          },
          triggerWhen: { op: condition[0], decimal: condition.slice(1) },
          lastSnapshot: {
            values: [value],
            period: 'legacy',
            state: 'unbound',
            observedAt: recordedAt
          }
        })
        if (check.success && reviewedQuantity(source, start, end, lens.unit)) {
          lib.checks.push(check.data)
        }
      }
    } else {
      requireThat(head, 'invalid_legacy_lens')
      page = { ...head, archived: true, revision: version, updatedAt: recordedAt }
    }
    lib.pages = lib.pages.filter((p) => p.id !== id)
    lib.pages.push(page)
    lib.revisions.push(page)
    lib.evolution.push(
      evolutionEntry.parse({
        id: `migration-${digest(rows[index])}`,
        pageId: id,
        revision: version,
        author: 'legacy',
        summary: edit.op === 'save' ? edit.title : 'Withdrawn',
        recordedAt,
        citationIds
      })
    )
  }
  lib.legacy = rows
  return redirects
}

export function authorizedLegacy(directory: string, lib: LensLibrary, scope?: LegacyScope) {
  let redirects = new Map<string, string>()
  let legacyUnavailable = false
  if (scope) {
    try {
      const legacy = legacyLens(directory, scope)
      if (legacy) {
        const target = {
          ...lib,
          checks: [...lib.checks],
          revisions: [...lib.revisions],
          citations: [...lib.citations],
          evolution: [...lib.evolution]
        }
        redirects = migrateLegacy(target, legacy)
        Object.assign(lib, target)
      } else if (lib.legacy?.length) {
        legacyUnavailable = true
      }
    } catch {
      legacyUnavailable = true
    }
  }
  return { redirects, legacyUnavailable }
}
