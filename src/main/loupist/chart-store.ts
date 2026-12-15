import { randomUUID } from 'node:crypto'
import Database from '../sqlite/sync-database'
import {
  aggregate,
  bucket,
  scopeChartCitation,
  supports,
  type ChartState,
  type CitationSnapshot,
  type ChartResult
} from '../../shared/chart'
import {
  isChartReplay,
  initialChart,
  sampleSource,
  sampleMinutes,
  legacySampleSource,
  replayId,
  replaySource
} from '../../shared/chart-sample'
import type { ChartRequest, ChartCommand, Timeframe } from '../../shared/rpc-contract/chart-params'
import { applyFrames } from './chart-feed'
import { requireThat } from './contract'

function view(state: ChartState, tf: Timeframe): ChartState {
  if (tf === state.resolution) {
    return { ...state, tf }
  }
  const bars = supports(state.resolution, tf)
    ? state.bars
    : state.source === sampleSource
      ? sampleMinutes()
      : []
  return { ...state, tf, bars: aggregate(bars, tf) }
}

type Actor = 'agent' | 'user'
function update(state: ChartState, c: ChartCommand, author: Actor): ChartState {
  switch (c.action) {
    case 'load': {
      requireThat(
        ![sampleSource, legacySampleSource, replaySource].includes(c.source),
        'Reserved source'
      )
      requireThat(
        c.expectedCursor === undefined || c.expectedCursor === state.cursor,
        'Chart changed before import'
      )
      requireThat(
        c.bars.every(
          (b, i) =>
            bucket(b.timestamp, c.tf) === b.timestamp &&
            (!i || c.bars[i - 1].timestamp < b.timestamp)
        ),
        'Bars must be aligned and strictly ascending'
      )
      return {
        ...state,
        ...(author === 'user' && c.expectedCursor !== undefined
          ? { selection: undefined, drawings: [] }
          : {}),
        sample: false,
        bars: c.bars,
        source: c.source,
        tf: c.tf,
        resolution: c.tf,
        revision: state.revision + 1,
        events: c.events ?? [],
        feed: undefined
      }
    }
    case 'restart-replay': {
      requireThat(
        author === 'user' &&
          isChartReplay(state) &&
          (!state.feed || state.feed.streamId === replayId),
        'Not a sample replay'
      )
      return {
        ...state,
        bars: initialChart(replayId).bars,
        revision: state.revision + 1,
        feed: undefined,
        selection: undefined
      }
    }
    case 'stream':
      requireThat(state.source !== sampleSource, 'Load a provider series before streaming')
      return applyFrames(state, c, Date.now())
    case 'select': {
      requireThat(
        author === 'user' && state.tf === c.tf && state.revision === c.revision,
        'Chart changed. Select the bars again.'
      )
      const { selection: _, feed: __, ...display } = view(state, c.tf)
      const bars = display.bars.filter((b) => b.timestamp >= c.from && b.timestamp <= c.to)
      requireThat(bars[0]?.timestamp === c.from && bars.at(-1)?.timestamp === c.to, 'Invalid range')
      const selection = scopeChartCitation({
        ...display,
        id: randomUUID(),
        from: c.from,
        to: c.to,
        bars
      })
      return { ...state, selection }
    }
    case 'timeframe':
      requireThat(
        supports(state.resolution, c.tf) || state.source === sampleSource,
        'Unsupported timeframe'
      )
      return { ...state, tf: c.tf }
    case 'indicator':
      return {
        ...state,
        studies: c.enabled
          ? [...new Set([...state.studies, c.study])]
          : state.studies.filter((s) => s !== c.study)
      }
    case 'draw':
      requireThat(state.drawings.length < 256, 'Drawing limit reached')
      return { ...state, drawings: [...state.drawings, { ...c, id: randomUUID(), author }] }
    case 'undo':
    case 'clear': {
      const last = state.drawings.findLast((d) => d.author === author)
      return {
        ...state,
        drawings: state.drawings.filter(
          (d) => d.author !== author || (c.action === 'undo' && d !== last)
        )
      }
    }
    case 'list':
    case 'open':
    case 'read-selection':
      return state
  }
}

export class ChartStore {
  private db: Database
  private hot?: { scope: string; state: ChartState }
  constructor(path: string | Database) {
    this.db = typeof path === 'string' ? new Database(path) : path
    this.db.pragma('journal_mode = WAL')
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS charts(scope TEXT, id TEXT, data TEXT, PRIMARY KEY(scope,id));
 CREATE TABLE IF NOT EXISTS tails(scope TEXT, id TEXT, data TEXT, PRIMARY KEY(scope,id));
 CREATE TABLE IF NOT EXISTS citations(scope TEXT, id TEXT, revision TEXT, data TEXT, PRIMARY KEY(scope,id,revision));`)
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
    let state =
      this.hot?.scope === scope && this.hot.state.objectRef.id === id ? this.hot.state : undefined
    let isNew = false
    if (!state) {
      const row = this.db.prepare('SELECT data FROM charts WHERE scope=? AND id=?').get(scope, id)
      const stored: ChartState = row ? JSON.parse(String(row.data)) : initialChart(id)
      if (stored.sample && stored.source === legacySampleSource) {
        stored.source = sampleSource
      }
      if (isChartReplay(stored)) {
        stored.sample = true
      }
      if (stored.selection) {
        stored.selection = scopeChartCitation(stored.selection)
      }
      const tail = this.db.prepare('SELECT data FROM tails WHERE scope=? AND id=?').get(scope, id)
      if (tail) {
        const patch: Pick<ChartState, 'revision' | 'cursor' | 'feed'> & {
          last: ChartState['bars'][number]
        } = JSON.parse(String(tail.data))
        stored.bars[stored.bars.length - 1] = patch.last
        stored.revision = patch.revision
        stored.cursor = patch.cursor
        stored.feed = patch.feed
      }
      state = stored
      isNew = !row
    }
    if ((c.action === 'open' || c.action === 'read-selection') && c.revision) {
      const row = this.db
        .prepare('SELECT data FROM citations WHERE scope=? AND id=? AND revision=?')
        .get(scope, id, c.revision)
      requireThat(row, 'Unknown citation revision')
      const selection: CitationSnapshot = scopeChartCitation(JSON.parse(String(row.data)))
      return { objects: [], state: { ...selection, selection }, current: view(state, selection.tf) }
    }
    if (isNew && c.action === 'read-selection') {
      return { objects: [], state }
    }
    const next = update(state, c, author)
    if (next !== state || isNew) {
      next.cursor = state.cursor + 1
      this.db.exec('BEGIN IMMEDIATE')
      try {
        if (c.action === 'select' && next.selection) {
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
            .run(scope, id, JSON.stringify(next))
        }
        check?.()
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }
    this.hot = { scope, state: next }
    const result = view(next, next.tf)
    return { objects: [], state: result }
  }
}
