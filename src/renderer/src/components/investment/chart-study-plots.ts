import { registerIndicator, type Chart } from 'klinecharts'
import { activePlots, plotStyle, type StudyInstance } from '../../../../shared/chart-compute'
import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'
import { pricePane } from './chart-panes'
import { drawStudy, type Layer, type Trace } from './chart-plot-drawing'
import type { StudyValues, ViewportRow } from './chart-viewport'

const name = 'loupist_study'
const volumeAxis = 'loupist_volume'

function leftScale(study: StudyInstance, leftAxis?: string) {
  if (study.paneId === pricePane) {
    return study.params.source === 'volume' ? volumeAxis : undefined
  }
  if (study.paneId !== leftAxis) {
    return
  }
  return study.origin.type === 'VOL' ? volumeAxis : 'loupist_left'
}

registerIndicator<ViewportRow, number, () => Layer>({
  name,
  calc: (_, indicator) => indicator.extendData().rows(),
  shouldUpdate: (prev, current) => ({
    calc: prev.calcParams[0] !== current.calcParams[0],
    draw: true
  }),
  draw: drawStudy
})

function createLayer(
  node: HTMLElement,
  study: StudyInstance,
  rows: Layer['rows'],
  bar: Layer['bar']
): Layer {
  const css = getComputedStyle(node)
  const resolve = (token: string) =>
    token.startsWith('#') ? token : css.getPropertyValue(`--${token}`).trim()
  const levels = new Map<string, number>()
  const traces: Trace[] = []
  for (const plot of activePlots(study)) {
    const style = plotStyle(study, plot)
    if (plot.level !== undefined) {
      levels.set(plot.key, plot.level)
    }
    if (!style.visible || !style.opacity) {
      continue
    }
    traces.push({
      plot,
      style,
      color: resolve(style.color),
      down: resolve(style.downColor ?? style.color)
    })
  }
  return { rows, bar, traces, levels }
}

export function studyPlots(chart: Chart, node: HTMLElement) {
  const attached = new Map<
    string,
    { paneId: string; yAxisId?: string; key: string; bounds: number[] }
  >()
  let values: StudyValues = {}
  let rawBars: ChartBar[] = []
  let version = 0

  function install(study: StudyInstance, existing: boolean, yAxisId?: string) {
    const { id } = study
    const paneId = yAxisId ? pricePane : study.paneId
    const layer = createLayer(
      node,
      study,
      () => values[id] ?? [],
      (i) => rawBars[i]
    )
    const keys = new Set<string>()
    const bounds: number[] = []
    for (const { plot, style } of layer.traces) {
      for (const key of plot.kind === 'fill' ? [plot.from, plot.to] : [plot.key]) {
        if (!key) {
          continue
        }
        const level = layer.levels.get(key)
        if (level !== undefined) {
          bounds.push(level)
        } else {
          keys.add(key)
        }
      }
      if (style.plotStyle === 'columns' || style.plotStyle === 'histogram') {
        bounds.push(0)
      }
    }
    const volume =
      yAxisId === volumeAxis || study.origin.type === 'VOL' || study.origin.type === 'OBV'
    const options = {
      id,
      paneId,
      yAxisId,
      zLevel: yAxisId ? -1 : 0,
      name,
      extendData: () => layer,
      figures: Array.from(keys, (key) => ({ key })),
      precision:
        paneId === pricePane && !yAxisId
          ? (chart.getSymbol()?.pricePrecision ?? 2)
          : volume
            ? 0
            : 2,
      shouldFormatBigNumber: volume
    }
    if (existing) {
      chart.overrideIndicator(options)
    } else {
      if (yAxisId) {
        chart.createYAxis({
          paneId,
          id: yAxisId,
          position: 'left',
          ...(yAxisId === volumeAxis ? { gap: { top: 0.9, bottom: 0.04 } } : {})
        })
      }
      chart.createIndicator(options, true)
    }
    if (paneId !== pricePane || yAxisId) {
      chart.overrideYAxis({
        paneId,
        id: yAxisId,
        createRange: ({ defaultRange }) => {
          const levels =
            yAxisId === volumeAxis
              ? Array.from(attached.values()).flatMap((s) =>
                  s.yAxisId === volumeAxis ? s.bounds : []
                )
              : bounds
          const from = Math.min(defaultRange.from, ...levels)
          const to = Math.max(defaultRange.to, ...levels)
          const range = to - from
          return {
            from,
            to,
            range,
            realFrom: from,
            realTo: to,
            realRange: range,
            displayFrom: from,
            displayTo: to,
            displayRange: range
          }
        }
      })
    }
    return bounds
  }
  return {
    update(studies: StudyInstance[], force = false, leftAxis?: string, bars = rawBars) {
      rawBars = bars
      for (const [id, current] of attached) {
        if (
          !studies.some(
            (s) =>
              s.id === id &&
              s.paneId === current.paneId &&
              leftScale(s, leftAxis) === current.yAxisId
          )
        ) {
          chart.removeIndicator({ id })
          attached.delete(id)
        }
      }
      for (const study of studies) {
        const { id, paneId, origin, styles, params } = study
        const key = JSON.stringify([origin, styles, params])
        const current = attached.get(id)
        if (!force && current?.key === key) {
          continue
        }
        const yAxisId = leftScale(study, leftAxis)
        const bounds = install(study, !!current, yAxisId)
        attached.set(id, { paneId, yAxisId, key, bounds })
      }
    },
    setValues(rows: StudyValues, pending = false) {
      const old = values
      values = rows
      version++
      for (const id of attached.keys()) {
        if (old[id] !== rows[id] || (rows[id] && !pending)) {
          chart.overrideIndicator({ name, id, calcParams: [version] })
        }
      }
    }
  }
}
