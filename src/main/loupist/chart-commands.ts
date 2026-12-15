import type { ScriptCommand } from './chart-script'
import {
  aggregate,
  bucket,
  supports,
  type ChartState,
  type ChartTemplate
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
import type { ChartCommand, Timeframe } from '../../shared/rpc-contract/chart-params'
import { captureRange } from './chart-observations'
import { editDrawings, visibleChart, type StoredChart } from './chart-drawings'
import { editStudies, paneLayout, type Actor } from './chart-layout'
import { applyFrames } from './chart-feed'
import { requireThat } from './contract'

export function view(stored: StoredChart, tf: Timeframe, author?: Actor): ChartState {
  const state = visibleChart(stored, author)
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

export function update(
  state: StoredChart,
  c: Exclude<ChartCommand, ScriptCommand>,
  author: Actor,
  templates: ChartTemplate[]
): StoredChart {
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
          ? { selection: undefined, drawings: [], drawingHistory: undefined }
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
      return { ...state, selection: captureRange(view(state, c.tf), c) }
    }
    case 'timeframe':
      requireThat(
        supports(state.resolution, c.tf) || state.source === sampleSource,
        'Unsupported timeframe'
      )
      return { ...state, tf: c.tf }
    case 'layout':
      requireThat(author === 'user', 'denied')
      return { ...state, layout: paneLayout(c.layout, state.studies) }
    case 'indicator':
    case 'study-add':
    case 'study-update':
    case 'study-remove':
    case 'study-move':
    case 'template-apply':
      return editStudies(
        state,
        c,
        author,
        templates,
        c.action === 'study-move' || c.action === 'study-update' ? view(state, state.tf) : state
      )
    case 'draw':
    case 'draw-update':
    case 'draw-delete':
    case 'draw-dismiss':
    case 'undo':
    case 'redo':
    case 'clear':
      return editDrawings(state, c, author)
    case 'study-catalog':
    case 'study-list':
    case 'study-values':
    case 'template-save':
    case 'template-delete':
    case 'template-list':
    case 'compare':
    case 'list':
    case 'open':
    case 'read-selection':
      return state
  }
}
