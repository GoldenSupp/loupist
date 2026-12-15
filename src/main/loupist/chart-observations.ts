import { randomUUID } from 'node:crypto'
import {
  chartCoverage,
  compareLatest,
  scopeChartCitation,
  type ChartComparison,
  type ChartState,
  type ChartView,
  type CitationSnapshot
} from '../../shared/chart'
import {
  supportsStudy,
  TaKernel,
  type StudyInstance,
  type PlotRow
} from '../../shared/chart-compute'
import type { ChartCommand } from '../../shared/rpc-contract/chart-params'
import { requireThat } from './contract'

function series(
  view: ChartView,
  study: StudyInstance,
  coverage = chartCoverage(view.bars)
): PlotRow[] {
  if (!supportsStudy(study, coverage)) {
    return view.bars.map(() => ({}))
  }
  return new TaKernel(study).reset(view.bars)
}

export function captureRange(
  state: ChartState,
  c: Extract<ChartCommand, { action: 'select' }>
): CitationSnapshot {
  const { selection: _, feed: __, ...display } = state
  const start = display.bars.findIndex((row) => row.timestamp === c.from)
  const end = display.bars.findIndex((row) => row.timestamp === c.to)
  requireThat(start !== -1 && end >= start, 'Invalid range')
  const coverage = chartCoverage(display.bars)
  const studyValues: Record<string, PlotRow[]> = {}
  let bytes = 0
  for (const study of display.studies) {
    const rows = series(display, study, coverage).slice(start, end + 1)
    bytes += Buffer.byteLength(JSON.stringify(rows))
    requireThat(bytes <= 16 * 1024 * 1024, 'Select a shorter range')
    studyValues[study.id] = rows
  }
  return scopeChartCitation({
    ...display,
    coverage,
    historyStart: display.bars[0].timestamp,
    previousClose: display.bars[start - 1]?.close,
    id: randomUUID(),
    from: c.from,
    to: c.to,
    bars: display.bars.slice(start, end + 1),
    studyValues
  })
}

export function compareObservations(
  snapshot: CitationSnapshot,
  latest: ChartView
): ChartComparison {
  requireThat(latest.bars.length, 'Unsupported timeframe')
  const bars = compareLatest(snapshot, latest)
  const index = new Map(latest.bars.map((b, i) => [b.timestamp, i]))
  const plots: ChartComparison['plots'] = []
  const edits: string[] = []
  const coverage = chartCoverage(latest.bars)
  let total = bars.length
  for (const study of snapshot.studies) {
    const current = latest.studies.find((s) => s.id === study.id)
    if (!current || JSON.stringify(current.params) !== JSON.stringify(study.params)) {
      edits.push(study.id)
    }
    const prior = snapshot.studyValues?.[study.id]
    if (!prior) {
      continue
    }
    const next = series(latest, study, coverage)
    for (const [i, bar] of snapshot.bars.entries()) {
      const row = next[index.get(bar.timestamp) ?? -1] ?? {}
      for (const plot of new Set([...Object.keys(prior[i]), ...Object.keys(row)])) {
        const before = prior[i][plot],
          after = row[plot]
        if (before !== after) {
          total++
          if (plots.length < 500) {
            plots.push({ timestamp: bar.timestamp, id: study.id, plot, before, after })
          }
        }
      }
    }
  }
  return {
    bars: bars.slice(0, 500),
    plots,
    edits,
    total,
    historyStart: latest.bars[0].timestamp,
    revision: latest.revision,
    source: latest.source
  }
}

export function studyPage(state: ChartState, c: Extract<ChartCommand, { action: 'study-values' }>) {
  const study = state.studies.find((s) => s.id === c.id)
  requireThat(study, 'Unknown study')
  requireThat((c.from ?? 0) <= (c.to ?? Infinity), 'Invalid range')
  const frozen = state.selection?.studyValues?.[study.id]
  if (c.revision) {
    requireThat(frozen, 'Indicator values were not saved')
  }
  const rows = c.revision ? frozen! : series(state, study)
  const first = state.bars.findIndex((b) => b.timestamp >= (c.from ?? 0))
  const end = state.bars.findLastIndex((b) => b.timestamp <= (c.to ?? Infinity)) + 1
  const limit = c.tail ?? (c.from !== undefined || c.to !== undefined ? 500 : 1)
  const start = first === -1 ? end : Math.max(first, end - limit)
  const values = state.bars
    .slice(start, end)
    .map(({ timestamp }, i) => ({ timestamp, plots: rows[start + i] }))
  return {
    study,
    values,
    previousTo: first !== -1 && start > first ? state.bars[start - 1].timestamp : undefined
  }
}
