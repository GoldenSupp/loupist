import { init, dispose, type KLineData, type PeriodType } from 'klinecharts'
import type { ChartBar, Timeframe } from '../../../../shared/rpc-contract/chart-params'
import type { StudyInstance } from '../../../../shared/chart-compute/model'
import { studyLead } from '../../../../shared/chart-compute/ta-kernel'
import { pricePrecision } from './chart-labels'
import { chartMarks } from './chart-marks'
import { studyPlots } from './chart-study-plots'
import { style } from './chart-theme'
import type { ChartViewportAdapter, PaneBounds } from './chart-viewport'

const periods: Record<Timeframe, PeriodType> = {
  '1m': 'minute',
  '5m': 'minute',
  '15m': 'minute',
  '1H': 'hour',
  '4H': 'hour',
  '1D': 'day',
  '1W': 'week',
  '1M': 'month'
}

function candle(bar: ChartBar, studyIndex: number): KLineData {
  const { timestamp, open, high, low, close, volume } = bar
  // KLineChart requires OHLC even for a close-only area. Never persist these display fallbacks.
  return {
    timestamp,
    studyIndex,
    open: open ?? close,
    high: high ?? close,
    low: low ?? close,
    close,
    volume: volume ?? undefined
  }
}

const pricePane = 'candle_pane'

export function mountChart(
  node: HTMLElement,
  hover: (index: number) => void,
  onPanes: (panes: Record<string, PaneBounds>) => void
): ChartViewportAdapter {
  const chart = init(node, {
    timezone: 'UTC',
    decimalFold: { format: String },
    hotkey: { enabled: false },
    layout: { pane: { minHeight: 72, height: 100, dragEnabled: true } }
  })
  if (!chart) {
    throw new Error('Chart unavailable')
  }
  const plots = studyPlots(chart, node)
  const marks = chartMarks(chart, node)
  let tf: Timeframe | undefined
  let line: boolean | undefined
  let projection = 0
  let bars: ChartBar[] = []
  let studies: StudyInstance[] = []
  let panes = [pricePane]
  let maximized: string | undefined
  let fittedSpace = chart.getBarSpace().bar
  let push: ((bar: KLineData) => void) | undefined
  chart.setDataLoader({
    getBars: ({ callback }) => callback(bars.map(candle), false),
    subscribeBar: ({ callback }) => {
      push = callback
    },
    unsubscribeBar: () => {
      push = undefined
    }
  })

  const fitTail = (reset = false) => {
    const maxMargin = node.clientWidth / 3
    if (reset || chart.getBarSpace().bar === fittedSpace) {
      const width = node.clientWidth - 96
      const count = Math.max(1, bars.length)
      const spacing = Math.max(width / (count + projection), (width - maxMargin) / count)
      fittedSpace = line ? Math.max(8, Math.min(1024, spacing)) : 8
      chart.setBarSpace(fittedSpace)
    }
    const space = Math.min(maxMargin, (projection + 1) * chart.getBarSpace().bar)
    chart.setOffsetRightDistance(Math.max(line ? 16 : 52, projection ? space : 0))
  }

  let frame = 0
  let paneKey = ''
  const measure = () => {
    if (frame) {
      return
    }
    frame = requestAnimationFrame(() => {
      frame = 0
      const bounds: Record<string, PaneBounds> = {}
      for (const id of panes) {
        const size = chart.getSize(id, 'main')
        if (!size?.height || !size.width) {
          continue
        }
        const { left, top, width, height } = size
        bounds[id] = { left, top, width, height }
      }
      const key = JSON.stringify(bounds)
      if (key !== paneKey) {
        paneKey = key
        onPanes(bounds)
      }
    })
  }
  const heights = new Map<string, number>()
  chart.subscribeAction('onPaneDrag', () => {
    for (const id of panes.slice(1)) {
      const size = chart.getSize(id)
      if (size?.height) {
        heights.set(id, size.height)
      }
    }
    measure()
  })
  let crosshairX: number | undefined
  const clearCrosshair = () => {
    crosshairX = undefined
  }
  const syncHover = () => {
    if (crosshairX === undefined) {
      return
    }
    const p = chart.convertFromPixel([{ x: crosshairX }])
    hover((Array.isArray(p) ? p[0] : p)?.dataIndex ?? -1)
  }
  chart.subscribeAction('onCrosshairChange', (event) => {
    if (event && typeof event === 'object' && 'x' in event && typeof event.x === 'number') {
      crosshairX = event.x
      syncHover()
    }
  })
  chart.subscribeAction('onVisibleRangeChange', syncHover)
  node.addEventListener('mouseleave', clearCrosshair)
  const resize = new ResizeObserver(() => {
    if (node.clientWidth && node.clientHeight) {
      const atTail = chart.getVisibleRange().to >= bars.length
      chart.resize()
      if (atTail) {
        fitTail()
      }
      measure()
    }
  })
  resize.observe(node)
  const axis = new ResizeObserver(measure)
  const pane = chart.getDom(pricePane, 'main')
  if (pane) {
    axis.observe(pane)
  }

  const theme = new MutationObserver(() => {
    style(chart, node, !!line, plots.barColor)
    marks.refreshTheme()
    plots.update(studies, true)
  })
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })

  return {
    update(data, change, nextLine, nextStudies, full) {
      const old = chart.getVisibleRange()
      const atTail = old.to >= bars.length
      const right = !atTail ? bars[old.to - 1]?.timestamp : undefined
      const format = line !== nextLine
      const timeframe = tf !== data.tf
      const countChanged = bars.length !== data.bars.length
      bars = data.bars
      if (timeframe || format) {
        clearCrosshair()
      }
      if (format) {
        line = nextLine
        chart.setLayoutOptions({ barSpaceLimit: { max: line ? 1024 : 50 } })
        style(chart, node, line, plots.barColor)
      }
      const symbol = chart.getSymbol()
      const precision =
        typeof change === 'number'
          ? pricePrecision(bars, change, symbol?.pricePrecision)
          : change === 'same' && symbol
            ? symbol.pricePrecision
            : pricePrecision(bars)
      const symbolChanged =
        symbol?.ticker !== data.objectRef.id || symbol.pricePrecision !== precision
      if (symbolChanged) {
        chart.setSymbol({ ticker: data.objectRef.id, pricePrecision: precision })
      }
      if (timeframe) {
        tf = data.tf
        chart.setPeriod({ type: periods[tf], span: Number.parseInt(tf, 10) })
      } else if (!symbolChanged && change !== 'same') {
        if (typeof change === 'number' && push) {
          for (let i = change; i < bars.length; i++) {
            push(candle(bars[i], i))
          }
        } else {
          chart.resetData()
        }
      }
      const lead = data.studyValues ? 0 : Math.max(0, ...nextStudies.map(studyLead))
      const projected = projection !== lead
      projection = lead
      if (format || timeframe || (atTail && (projected || (line && countChanged)))) {
        fitTail(format)
      }
      if (
        right !== undefined &&
        symbol?.ticker === data.objectRef.id &&
        (format || change === 'reset' || symbolChanged)
      ) {
        chart.scrollToTimestamp(right)
      }

      studies = nextStudies
      plots.update(studies, symbolChanged)
      const nextPanes = [
        pricePane,
        ...studies.filter((s) => s.paneId !== pricePane).map((s) => s.paneId)
      ]
      const nextMax = full && nextPanes.includes(full) ? full : undefined
      if (
        nextMax !== maximized ||
        panes.length !== nextPanes.length ||
        panes.some((id, i) => nextPanes[i] !== id)
      ) {
        for (const id of heights.keys()) {
          if (!data.studies.some((s) => s.paneId === id)) {
            heights.delete(id)
          }
        }
        for (const [order, id] of nextPanes.entries()) {
          const options = chart.getPaneOptions(id)
          if (!options || Array.isArray(options)) {
            continue
          }
          const state = id === nextMax ? 'maximize' : 'normal'
          if (options.state !== state || options.order !== order) {
            chart.setPaneOptions({
              id,
              order,
              state,
              ...(!panes.includes(id) && heights.has(id) ? { height: heights.get(id) } : {})
            })
          }
        }
        maximized = nextMax
        panes = nextPanes
        measure()
      }
    },
    setValues: plots.setValues,
    paint: marks.paint,
    point(x, y, range) {
      const id = range
        ? panes.find((id) => {
            const size = chart.getSize(id, 'main')
            return size && y >= size.top && y < size.top + size.height
          })
        : pricePane
      if (!id) {
        return
      }
      const pane = chart.getSize(id, 'main')
      if (
        !pane ||
        x < pane.left ||
        x >= pane.left + pane.width ||
        y < pane.top ||
        y >= pane.top + pane.height
      ) {
        return
      }
      const points = chart.convertFromPixel([{ x: x - pane.left, y }], {
        paneId: id,
        absolute: true
      })
      const p = Array.isArray(points) ? points[0] : points
      if (p?.dataIndex === undefined || p.value === undefined || !Number.isFinite(p.value)) {
        return
      }
      const bar = bars[Math.max(0, Math.min(bars.length - 1, p.dataIndex))]
      if (!bar) {
        return
      }
      return {
        timestamp: bar.timestamp,
        value: Number(p.value.toFixed(Math.max(6, chart.getSymbol()?.pricePrecision ?? 0)))
      }
    },
    destroy() {
      theme.disconnect()
      resize.disconnect()
      axis.disconnect()
      node.removeEventListener('mouseleave', clearCrosshair)
      cancelAnimationFrame(frame)
      dispose(chart)
    }
  }
}
