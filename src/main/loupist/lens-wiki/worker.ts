import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import type { DatabaseSync } from 'node:sqlite'
import { citationId, evolutionEntry } from '../../../shared/loupist/lens-page'
import type { LensRequest } from '../../../shared/loupist/lens-request'
import {
  checkDefinition,
  entityRef,
  lensCheck,
  portableDimension,
  type WorldBindingPort
} from '../../../shared/loupist/lens-wiki'
import { compareDecimals } from '../../../shared/loupist/decimal-check'
import { requireThat } from '../contract'
import { WorldBindingAdapter } from '../knowledge/world-binding-adapter'
import { archivePage, resolveSuggestion } from './authoring'
import { comparePeers } from './compare'
import { evaluateChecks } from './checks'
import { exportLens, importLens } from './exchange'
import { citationRefs } from './guards'
import { backlinks, ensureIndex, searchPages } from './index'
import { authorizedLegacy, type LegacyScope } from './migration'
import { pickDraft, author, evidence, handleRules } from './page-input'
import { lensExists, readRules, withLens, type LensLibrary } from './store'

export type LensWork = {
  scopeKey: string
  actor: 'agent' | 'user'
  request:
    | LensRequest
    | { action: 'worldCommit' }
    | { action: 'hasContent' }
    | { action: 'hasEnabledChecks' }
    | { action: 'activeRules' }
  instructed?: boolean
  legacy: LegacyScope
  world?: ReturnType<WorldBindingAdapter['toSnapshot']>
}

function runRequest(
  lib: LensLibrary,
  db: DatabaseSync,
  work: LensWork,
  world: WorldBindingPort,
  redirects: Map<string, string>
) {
  const { request, actor } = work
  const desktop = actor === 'user'
  const pages = lib.pages.filter((p) =>
    p.id.startsWith('thesis/migrated-')
      ? desktop && redirects.has(p.id.slice('thesis/migrated-'.length))
      : desktop || !p.restricted
  )
  const visible = new Set(pages.map((p) => p.id))
  const checks = lib.checks.filter((c) => visible.has(c.pageId))
  if (request.action === 'worldCommit') {
    const active = new Set(pages.filter((p) => !p.archived).map((p) => p.id))
    return evaluateChecks(
      db,
      checks.filter((c) => c.enabled && active.has(c.pageId)),
      world,
      true
    ).some((r) => r.fresh)
  }
  if (
    request.action === 'activeRules' ||
    request.action === 'hasContent' ||
    request.action === 'hasEnabledChecks'
  ) {
    throw new Error('invalid')
  }
  const { action, input, id: requested, expectedRevision, limit = 50 } = request
  requireThat(
    desktop || input?.userInstructed !== true || work.instructed,
    'user_instruction_required'
  )
  const id = requested && (redirects.get(requested) ?? requested)
  const head = pages.find((p) => p.id === id)
  const active = pages.filter((p) => !p.archived)
  const selectedChecks = id ? checks.filter((c) => c.pageId === id) : checks
  switch (action) {
    case 'status':
      return { pages: active.length, checks: checks.length, rulesEnabled: lib.rules.enabled }
    case 'list':
    case 'search':
    case 'backlinks': {
      let rows = active
      if (action === 'search') {
        requireThat(request.query, 'invalid')
        const index = new Map(active.map((p) => [p.id, p]))
        rows = searchPages(db, request.query, desktop).flatMap((key) => index.get(key) ?? [])
      }
      if (action === 'backlinks') {
        requireThat(head, 'missing')
        const ids = new Set(backlinks(db, head.id, desktop))
        rows = rows.filter((p) => ids.has(p.id))
      }
      return rows
        .filter(
          (p) =>
            (!request.kind || p.kind === request.kind) &&
            (!request.tag || p.tags.includes(request.tag))
        )
        .slice(0, limit)
        .map(({ id, kind, title, revision, tags, updatedAt }) => ({
          id,
          kind,
          title,
          revision,
          tags,
          updatedAt
        }))
    }
    case 'page.show': {
      requireThat(head, 'missing')
      const page = { ...head, ...pickDraft(head, desktop) }
      const refs = new Set(citationRefs(page.body))
      const citations = lib.citations
        .filter((c) => c.pageIds.includes(page.id) && (desktop || refs.has(c.id)))
        .map((c) =>
          desktop ? c : { ...c, pageIds: [page.id], quote: evidence(c.quote), untrusted: true }
        )
      const evolution = lib.evolution
        .filter((e) => e.pageId === page.id && (desktop || e.author === 'agent'))
        .map((e) =>
          desktop ? e : { ...e, citationIds: e.citationIds.filter((ref) => refs.has(ref)) }
        )
      const bindings = [...page.entities, ...page.peers].map((ref) => {
        const binding = world.resolveEntity(ref)
        return { key: ref.key, ...(desktop ? binding : { status: binding.status }) }
      })
      return {
        page,
        citations,
        evolution,
        bindings,
        checks: selectedChecks,
        readings: evaluateChecks(db, selectedChecks, world, false),
        ...(desktop && request.includeHistory
          ? { revisions: lib.revisions.filter((p) => p.id === id) }
          : {})
      }
    }
    case 'page.create':
      return author(lib, request, actor)
    case 'page.patch':
      requireThat(head && !head.id.startsWith('thesis/migrated-'), 'missing')
      return author(lib, request, actor, head)
    case 'page.archive':
      requireThat(
        head && !head.id.startsWith('thesis/migrated-') && expectedRevision !== undefined,
        'missing'
      )
      return archivePage(lib, head.id, expectedRevision, actor)
    case 'evolution.add': {
      requireThat(head && !head.archived && !head.id.startsWith('thesis/migrated-'), 'missing')
      const entry = evolutionEntry
        .pick({ summary: true, citationIds: true })
        .parse({ citationIds: [], ...input })
      const refs = citationRefs(pickDraft(head, desktop).body)
      requireThat(
        entry.citationIds.every((c) => refs.includes(c)),
        'invalid_citation'
      )
      const item = evolutionEntry.parse({
        ...entry,
        id: randomUUID(),
        pageId: id,
        revision: head.revision,
        author: actor,
        recordedAt: new Date().toISOString()
      })
      lib.evolution.push(item)
      return item
    }
    case 'suggestion.list':
      requireThat(desktop, 'denied')
      return lib.suggestions.filter((s) => !id || s.pageId === id)
    case 'suggestion.resolve':
      requireThat(desktop && id && expectedRevision !== undefined, 'denied')
      return resolveSuggestion(lib, id, z.boolean().parse(input?.accept), expectedRevision)
    case 'rules.get':
    case 'rules.toggle':
    case 'rules.set':
      return handleRules(lib, request, desktop)
    case 'check.list':
      return selectedChecks
    case 'check.upsert': {
      requireThat(head && !head.archived && !head.id.startsWith('thesis/migrated-'), 'missing')
      const definition = checkDefinition.parse(input)
      const previous = lib.checks.find((c) => c.id === definition.id)
      requireThat(
        !previous || (previous.pageId === id && (desktop || previous.createdBy === 'agent')),
        'denied'
      )
      const predicate = definition.triggerWhen
      requireThat(
        predicate.op !== 'between' || compareDecimals(predicate.min, predicate.max) <= 0n,
        'invalid_range'
      )
      const item = lensCheck.parse({
        ...definition,
        pageId: id,
        createdAt: new Date().toISOString(),
        createdBy: actor
      })
      lib.checks = lib.checks.filter((c) => c.id !== item.id)
      lib.checks.push(item)
      db.exec('CREATE TABLE IF NOT EXISTS lens_alerts(id TEXT PRIMARY KEY,state TEXT NOT NULL)')
      db.prepare('DELETE FROM lens_alerts WHERE id=?').run(item.id)
      const [reading] = evaluateChecks(db, [item], world, true)
      return { check: item, reading, lensAlert: reading.fresh }
    }
    case 'check.remove': {
      const check = checks.find((c) => c.id === citationId.parse(id))
      requireThat(
        check &&
          (desktop || check.createdBy === 'agent') &&
          !check.pageId.startsWith('thesis/migrated-'),
        'denied'
      )
      lib.checks = lib.checks.filter((c) => c.id !== id)
      return { removed: true }
    }
    case 'check.evaluate':
      return evaluateChecks(db, selectedChecks, world, false)
    case 'compare': {
      const peers = z
        .array(entityRef)
        .min(1)
        .max(50)
        .parse(input?.peers ?? (head && [...head.entities, ...head.peers]))
      const dimensions = z
        .array(portableDimension)
        .min(1)
        .max(64)
        .parse(
          input?.dimensions ??
            selectedChecks.flatMap((c) => (c.target.kind === 'metric' ? [c.target.dimension] : []))
        )
      return comparePeers(peers, dimensions, selectedChecks, world, request.mode)
    }
    case 'export':
      requireThat(
        desktop || (!request.includeUserNotes && !request.includeHistory && !request.includeRules),
        'denied'
      )
      return { bundle: exportLens(lib, request) }
    case 'import':
      requireThat(request.bundle, 'invalid')
      return importLens(lib, request.bundle, desktop)
    case 'world.export':
    case 'world.import':
    case 'world.imports':
      throw new Error('invalid_lens_request')
  }
}

export function runLens(directory: string, work: LensWork, live: () => void) {
  live()
  requireThat(/^[a-f0-9]{64}$/.test(work.scopeKey), 'denied')
  const root = join(directory, 'loupist', 'lens', work.scopeKey)
  const action = work.request.action
  if (action === 'activeRules') {
    const rules = readRules(root)
    return rules?.enabled ? rules.body : undefined
  }
  if (action === 'hasContent' || action === 'hasEnabledChecks') {
    return lensExists(root, action)
  }
  const world = new WorldBindingAdapter(...(work.world ?? [[]]))
  try {
    return withLens(
      root,
      (lib, db) => {
        const { redirects, legacyUnavailable } = authorizedLegacy(
          directory,
          lib,
          work.actor === 'user' && action !== 'worldCommit' ? work.legacy : undefined
        )
        if (redirects.size) {
          ensureIndex(db, lib.pages)
        }
        const result = runRequest(lib, db, work, world, redirects)
        requireThat(Buffer.byteLength(JSON.stringify(result)) <= 8 * 1024 * 1024, 'frame_too_large')
        return action === 'status' && legacyUnavailable && result && typeof result === 'object'
          ? { ...result, legacyUnavailable }
          : result
      },
      live
    )
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      throw new Error(action === 'import' ? 'invalid_lens_bundle' : 'invalid_lens_request')
    }
    throw error
  }
}
