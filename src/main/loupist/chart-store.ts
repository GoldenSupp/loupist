import Database from '../sqlite/sync-database'
import { chartAndRecordTables } from './storage/table-schema'
import {
  chartCoverage,
  scopeChartCitation,
  type CitationSnapshot,
  type ChartResult
} from '../../shared/chart'
import {
  isChartReplay,
  initialChart,
  sampleSource,
  legacySampleSource
} from '../../shared/chart-sample'
import type { ChartRequest } from '../../shared/rpc-contract/chart-params'
import { compareObservations, studyPage } from './chart-observations'
import {
  checkLayout,
  normalizeLayout,
  readTemplates,
  writeTemplates,
  type Actor
} from './chart-layout'
import { isScriptCommand, scriptCommand } from './chart-script'
import { retainScriptVersions, scriptVersion } from './chart-script-store'
import { studyNames } from './chart-receipt'
import { chartTail } from './chart-feed'
import { requireThat } from './contract'
import { update, view } from './chart-commands'
import type { StoredChart } from './chart-drawings'

export class ChartStore {
  private db: Database
  private hot?: { scope: string; state: StoredChart; version: unknown }
  constructor(path: string | Database) {
    this.db = typeof path === 'string' ? new Database(path) : path
    if (typeof path !== 'string') {
      return
    }
    this.db.pragma('journal_mode = WAL')
    for (const sql of Object.values(chartAndRecordTables)) {
      this.db.exec(sql.replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS '))
    }
  }
  close() {
    this.db.close()
  }
  run(
    scope: string,
    { objectId: id, command: c }: ChartRequest,
    author: Actor,
    check?: () => void,
    legacyScope?: string
  ): ChartResult {
    if (c.action === 'list') {
      let legacyAvailable: boolean | undefined
      if (legacyScope && author === 'user' && scope !== legacyScope) {
        const available = this.db.prepare(
          'SELECT id FROM charts WHERE scope=? EXCEPT SELECT id FROM charts WHERE scope=?'
        )
        if (c.recoverLegacy) {
          this.db.exec('BEGIN IMMEDIATE')
          try {
            for (const table of ['tails', 'citations', 'charts']) {
              this.db
                .prepare(
                  `UPDATE ${table} SET scope=? WHERE scope=? AND id IN (SELECT id FROM charts WHERE scope=? EXCEPT SELECT id FROM charts WHERE scope=?)`
                )
                .run(scope, legacyScope, legacyScope, scope)
            }
            check?.()
            this.db.exec('COMMIT')
            this.hot = undefined
          } finally {
            if (this.db.isTransaction) {
              this.db.exec('ROLLBACK')
            }
          }
        }
        legacyAvailable = !!available.get(legacyScope, scope)
      }
      const rows = this.db.prepare('SELECT id FROM charts WHERE scope=? ORDER BY id').all(scope)
      return { objects: rows.map((r) => String(r.id)), legacyAvailable }
    }
    if (c.action === 'study-catalog') {
      return { objects: [] }
    }
    if (c.action === 'template-list') {
      return { objects: [], ...readTemplates(this.db, scope) }
    }
    const read =
      c.action === 'read-selection' ||
      c.action === 'study-list' ||
      c.action === 'study-values' ||
      c.action === 'compare' ||
      (isScriptCommand(c) &&
        !['script-attach', 'script-revise', 'script-put', 'script-delete'].includes(c.action)) ||
      (c.action === 'open' && c.revision)
    this.db.exec(read ? 'BEGIN' : 'BEGIN IMMEDIATE')
    try {
      const version = this.db.pragma('data_version', { simple: true })
      let state =
        this.hot?.scope === scope &&
        this.hot.version === version &&
        this.hot.state.objectRef.id === id
          ? this.hot.state
          : undefined
      let isNew = false
      const citation = (revision: string) => {
        const row = this.db
          .prepare('SELECT data FROM citations WHERE scope=? AND id=? AND revision=?')
          .get(scope, id, revision)
        requireThat(row, 'Unknown citation revision')
        const snapshot: CitationSnapshot = JSON.parse(String(row.data))
        return scopeChartCitation(normalizeLayout(snapshot))
      }
      if (!state) {
        const row = this.db.prepare('SELECT data FROM charts WHERE scope=? AND id=?').get(scope, id)
        const raw: StoredChart & { selectionId?: string } = row
          ? JSON.parse(String(row.data))
          : initialChart(id)
        const { selectionId, ...stored } = normalizeLayout(raw)

        if (stored.sample && stored.source === legacySampleSource) {
          stored.source = sampleSource
        }
        if (isChartReplay(stored)) {
          stored.sample = true
        }
        if (selectionId) {
          stored.selection = citation(selectionId)
        } else if (stored.selection) {
          stored.selection = scopeChartCitation(normalizeLayout(stored.selection))
        }
        const tail = this.db.prepare('SELECT data FROM tails WHERE scope=? AND id=?').get(scope, id)
        if (tail) {
          const patch: Pick<StoredChart, 'revision' | 'cursor' | 'feed'> & {
            last: StoredChart['bars'][number]
          } = JSON.parse(String(tail.data))
          stored.bars[stored.bars.length - 1] = patch.last
          stored.revision = patch.revision
          stored.cursor = patch.cursor
          stored.feed = patch.feed
        }
        state = stored
        isNew = !row
      }
      if ('revision' in c && typeof c.revision === 'string') {
        const selection = citation(c.revision)
        const pinned = { ...selection, selection }
        if (c.action === 'compare') {
          return {
            objects: [],
            comparison: compareObservations(selection, view(state, selection.tf), (origin) =>
              scriptVersion(this.db, scope, origin)
            )
          }
        }
        return {
          objects: [],
          state: pinned,
          ...(c.action === 'study-values' ? { page: studyPage(pinned, c) } : {}),
          ...(c.action === 'read-selection' || c.action === 'open'
            ? { current: view(state, selection.tf, author) }
            : {})
        }
      }
      if (
        c.action === 'study-list' ||
        c.action === 'study-values' ||
        c.action === 'read-selection'
      ) {
        const display = view(state, state.tf, author)
        if (c.action === 'read-selection') {
          return { objects: [], state: { ...display, ...readTemplates(this.db, scope) } }
        }
        return {
          objects: [],
          state: display,
          ...(c.action === 'study-values' ? { page: studyPage(display, c) } : {})
        }
      }
      checkLayout(state, c)
      const saved =
        c.action === 'stream' ||
        (isScriptCommand(c) && c.action !== 'script-attach' && c.action !== 'script-revise')
          ? undefined
          : readTemplates(this.db, scope)
      if ('templateVersion' in c && c.templateVersion !== undefined) {
        requireThat(c.templateVersion === saved?.templateVersion, 'Templates changed')
      }
      if (saved && (c.action === 'template-save' || c.action === 'template-delete')) {
        const templates = writeTemplates(this.db, scope, state, author, c, saved)
        check?.()
        this.db.exec('COMMIT')
        return { objects: [], state: { ...view(state, state.tf, author), ...templates } }
      }
      let changed: StoredChart
      let script: ChartResult['script']
      if (isScriptCommand(c)) {
        const result = scriptCommand(this.db, scope, state, c, author)
        script = result.script
        if (!result.state) {
          if (script.ok && !read) {
            check?.()
            this.db.exec('COMMIT')
          }
          return { objects: [], script }
        }
        changed = result.state
      } else {
        changed = update(state, c, author, saved?.templates ?? [])
      }
      const next = changed === state && isNew ? { ...state } : changed
      if (next !== state) {
        next.cursor = state.cursor + 1
        if (changed !== state && c.action !== 'select' && c.action !== 'stream') {
          next.layoutRevision++
        }
        if (c.action === 'select' && next.selection) {
          retainScriptVersions(this.db, scope, next.studies)
          this.db
            .prepare('INSERT INTO citations VALUES (?,?,?,?)')
            .run(scope, id, next.selection.id, JSON.stringify(next.selection))
        }
        // Same-bucket frames only replace the tail, avoiding a history rewrite on each tick.
        const last = next.bars.at(-1)
        if (
          !isNew &&
          last &&
          c.action === 'stream' &&
          state.bars.at(-1)?.timestamp === last.timestamp &&
          !c.frames.some((f) => f.type === 'correct')
        ) {
          const { cursor, revision, feed } = next
          this.db
            .prepare('INSERT OR REPLACE INTO tails VALUES (?,?,?)')
            .run(scope, id, JSON.stringify({ cursor, revision, feed, last }))
        } else {
          this.db.prepare('DELETE FROM tails WHERE scope=? AND id=?').run(scope, id)
          this.db
            .prepare('INSERT OR REPLACE INTO charts VALUES (?,?,?)')
            .run(
              scope,
              id,
              JSON.stringify({ ...next, selection: undefined, selectionId: next.selection?.id })
            )
        }
        check?.()
      }
      this.db.exec('COMMIT')
      this.hot = { scope, state: next, version }
      const result = view(next, next.tf, author)
      if (c.action === 'stream') {
        const {
          objectRef,
          cursor,
          revision,
          layoutRevision,
          tf,
          resolution,
          source,
          sample,
          feed,
          bars,
          selection
        } = result
        const coverage = chartCoverage(bars)
        const tail = chartTail(view(state, tf), result, c, coverage)
        return {
          objects: [],
          state: result,
          stream: {
            objectRef,
            cursor,
            revision,
            layoutRevision,
            tf,
            resolution,
            source,
            sample,
            feed,
            count: bars.length,
            last: bars.at(-1),
            coverage,
            ...studyNames(result, coverage),
            selectionId: selection?.id,
            tail
          }
        }
      }
      return { objects: [], state: { ...result, ...saved }, script }
    } finally {
      if (this.db.isTransaction) {
        this.db.exec('ROLLBACK')
      }
    }
  }
}
