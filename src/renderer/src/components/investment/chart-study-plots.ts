import { registerIndicator, type Chart } from 'klinecharts'
import { activePlots, plotStyle, type StudyInstance } from '../../../../shared/chart-compute'
import { drawStudy, type Layer, type Trace } from './chart-plot-drawing'
import { traceColor } from './chart-script-visuals'
import { studyKey, type StudyValues, type ViewportRow } from './chart-viewport'

const name = 'loupist_study'

registerIndicator<ViewportRow, number, () => Layer>({
  name,
  calc: (_, indicator) => indicator.extendData().rows(),
  shouldUpdate: (prev, current) => ({
    calc: prev.calcParams[0] !== current.calcParams[0],
    draw: true
  }),
  draw: drawStudy
})

function createLayer(node: HTMLElement, study: StudyInstance, rows: Layer['rows']): Layer {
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
      colorKey:
        study.origin.kind === 'script' && !study.styles[plot.key]?.color
          ? `${plot.key}$color`
          : undefined,
      color: resolve(style.color),
      down: resolve(style.downColor ?? style.color)
    })
  }
  return {
    rows,
    traces,
    levels,
    behindCandles: study.origin.kind === 'script' && study.paneId === 'candle_pane'
  }
}

export function studyPlots(chart: Chart, node: HTMLElement) {
  const attached = new Map<string, { paneId: string; key: string; bars: Trace[] }>()
  const barTints: { id: string; trace: Trace }[] = []
  let values: StudyValues = {}
  let version = 0

  function install(study: StudyInstance, existing: boolean) {
    const { id, paneId } = study
    const layer = createLayer(node, study, () => values[id] ?? [])
    const keys = new Set<string>()
    const bounds: number[] = []
    for (const { plot, style } of layer.traces) {
      if (
        plot.kind !== 'fill' &&
        plot.kind !== 'hline' &&
        plot.kind !== 'plot' &&
        plot.location !== 'absolute'
      ) {
        continue
      }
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
    const volume = study.origin.type === 'VOL' || study.origin.type === 'OBV'
    const precision = study.origin.kind === 'script' ? study.origin.manifest.precision : undefined
    const options = {
      id,
      paneId,
      name,
      extendData: () => layer,
      figures: Array.from(keys, (key) => ({ key })),
      precision:
        paneId === 'candle_pane'
          ? (chart.getSymbol()?.pricePrecision ?? 2)
          : (precision ?? (volume ? 0 : 2)),
      shouldFormatBigNumber: volume
    }
    if (existing) {
      chart.overrideIndicator(options)
    } else {
      chart.createIndicator(options, true)
    }
    if (paneId !== 'candle_pane') {
      chart.overrideYAxis({
        paneId,
        createRange: ({ defaultRange }) => {
          const from = Math.min(defaultRange.from, ...bounds)
          const to = Math.max(defaultRange.to, ...bounds)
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
    return layer.traces.filter(({ plot }) => plot.kind === 'bar')
  }
  return {
    barColor(index: number) {
      for (let i = barTints.length - 1; i >= 0; i--) {
        const { id, trace } = barTints[i]
        const row = values[id]?.[index]
        if (row?.[trace.plot.key] === undefined) {
          continue
        }
        const color = traceColor(trace, row)
        const alpha = trace.style.opacity
        return alpha === 1 ? color : `color-mix(in srgb, ${color} ${alpha * 100}%, transparent)`
      }
      return undefined
    },
    update(studies: StudyInstance[], force = false) {
      for (const [id, current] of attached) {
        if (!studies.some((s) => s.id === id && s.paneId === current.paneId)) {
          chart.removeIndicator({ id })
          attached.delete(id)
        }
      }
      barTints.length = 0
      for (const study of studies) {
        const { id, paneId } = study
        const key = studyKey(study, true)
        let current = attached.get(id)
        if (force || current?.key !== key) {
          current = { paneId, key, bars: install(study, !!current) }
          attached.set(id, current)
        }
        for (const trace of current.bars) {
          barTints.push({ id, trace })
        }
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
