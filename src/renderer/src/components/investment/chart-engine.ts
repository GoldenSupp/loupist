import { init, dispose, type KLineData, type PeriodType } from 'klinecharts'
import type { ChartBar, ChartLayout, Timeframe } from '../../../../shared/rpc-contract/chart-params'
import type { StudyInstance } from '../../../../shared/chart-compute/model'
import { studyLead } from '../../../../shared/chart-compute/ta-kernel'
import { pricePrecision } from './chart-labels'
import { chartMarks } from './chart-marks'
import { studyPlots } from './chart-study-plots'
import { style } from './chart-theme'
import { chartPanes } from './chart-panes'
import type { ChartGestures, ChartViewportAdapter, PaneBounds } from './chart-viewport'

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

export function mountChart(
  node: HTMLElement,
  hover: (index: number) => void,
  onPanes: (panes: Record<string, PaneBounds>) => void,
  gestures: ChartGestures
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
  const panes = chartPanes(chart, node, onPanes, gestures.resize)
  const marks = chartMarks(chart, node, gestures, panes.axisId)
  let tf: Timeframe | undefined
  let line: boolean | undefined
  let projection = 0
  let bars: ChartBar[] = []
  let studies: StudyInstance[] = []
  let layout: ChartLayout = {}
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
      panes.measure()
    }
  })
  resize.observe(node)
  const theme = new MutationObserver(() => {
    style(chart, node, layout.series ?? 'candles', plots.barColor)
    marks.refreshTheme()
    plots.update(studies, true, layout.leftAxis)
  })
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })

  return {
    update(data, change, nextLayout, nextStudies, display) {
      const series = nextLayout.series ?? 'candles'
      const nextLine = series === 'area'
      const switching = layout.series !== series
      if (switching && (layout.series === 'heikin' || series === 'heikin')) {
        change = 'reset'
      }
      layout = nextLayout
      const old = chart.getVisibleRange()
      const atTail = old.to >= bars.length
      const right = !atTail ? bars[old.to - 1]?.timestamp : undefined
      const format = line !== nextLine
      const timeframe = tf !== data.tf
      const countChanged = bars.length !== display.length
      bars = display
      if (timeframe || format) {
        clearCrosshair()
      }
      if (format || switching) {
        line = nextLine
        chart.setLayoutOptions({ barSpaceLimit: { max: line ? 1024 : 50 } })
        style(chart, node, series, plots.barColor)
      }
      const symbol = chart.getSymbol()
      const precision =
        typeof change === 'number'
          ? pricePrecision(data.bars, change, symbol?.pricePrecision)
          : change === 'same' && symbol
            ? symbol.pricePrecision
            : pricePrecision(data.bars)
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
      plots.update(studies, symbolChanged, layout.leftAxis, data.bars)
      panes.update(studies, layout)
    },
    setValues: plots.setValues,
    paint: marks.paint,
    timestamp(x, y) {
      for (const paneId of panes.ids()) {
        const pane = chart.getSize(paneId, 'main')
        if (
          !pane ||
          x < pane.left ||
          x >= pane.left + pane.width ||
          y < pane.top ||
          y >= pane.top + pane.height
        ) {
          continue
        }
        const points = chart.convertFromPixel([{ x: x - pane.left }], {
          paneId,
          yAxisId: panes.axisId(paneId),
          absolute: true
        })
        const index = (Array.isArray(points) ? points[0] : points)?.dataIndex
        if (index != null) {
          return bars[Math.max(0, Math.min(bars.length - 1, index))]?.timestamp
        }
      }
      return undefined
    },
    destroy() {
      theme.disconnect()
      resize.disconnect()
      panes.destroy()
      marks.destroy()
      node.removeEventListener('mouseleave', clearCrosshair)
      dispose(chart)
    }
  }
}
