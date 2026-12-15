import type { IndicatorDrawParams } from 'klinecharts'
import type { PlotDef, plotStyle } from '../../../../shared/chart-compute'
import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'
import { plotDown, type ViewportRow } from './chart-viewport'

export type Trace = {
  plot: PlotDef
  style: ReturnType<typeof plotStyle>
  color: string
  down: string
}
export type Layer = {
  rows: () => ViewportRow[]
  bar: (i: number) => ChartBar | undefined
  levels: Map<string, number>
  traces: Trace[]
}
type Draw = IndicatorDrawParams<ViewportRow, number, () => Layer>

function band(
  { ctx, xAxis, yAxis, bounding, indicator }: Draw,
  { plot, color, down, style }: Trace,
  levels: Layer['levels'],
  start: number,
  end: number
) {
  if (!plot.from || !plot.to) {
    return
  }
  const first = levels.get(plot.from)
  const second = levels.get(plot.to)
  const y = (v: number) => yAxis.convertToPixel(v)
  ctx.globalAlpha = style.opacity
  ctx.fillStyle = color
  if (first !== undefined && second !== undefined) {
    ctx.fillRect(0, y(first), bounding.width, y(second) - y(first))
    return
  }
  const rise = new Path2D()
  const fall = new Path2D()
  let prev: { x: number; a: number; b: number } | undefined
  for (let i = start; i < end; i++) {
    const row = indicator.result[i]
    const from = first ?? row?.[plot.from]
    const to = second ?? row?.[plot.to]
    if (from === undefined || to === undefined) {
      prev = undefined
      continue
    }
    const x = xAxis.convertToPixel(i)
    const a = y(from)
    const b = y(to)
    if (prev) {
      const delta = prev.a - prev.b
      const change = a - b
      let path = plot.coloring === 'cloud' && (delta || change) > 0 ? fall : rise
      path.moveTo(prev.x, prev.a)
      path.lineTo(prev.x, prev.b)
      if (change * delta < 0) {
        const fraction = delta / (delta - change)
        const cx = prev.x + fraction * (x - prev.x)
        const cy = prev.a + fraction * (a - prev.a)
        path.lineTo(cx, cy)
        path.closePath()
        path = plot.coloring === 'cloud' && change > 0 ? fall : rise
        path.moveTo(cx, cy)
      }
      path.lineTo(x, b)
      path.lineTo(x, a)
      path.closePath()
    }
    prev = { x, a, b }
  }
  function shade(path: Path2D, tint: string) {
    ctx.fillStyle = tint
    ctx.fill(path)
  }
  shade(rise, color)
  if (plot.coloring === 'cloud') {
    shade(fall, down)
  }
}

function trace(
  { ctx, chart, xAxis, yAxis, bounding, indicator }: Draw,
  { plot, color, down, style }: Trace,
  start: number,
  end: number
) {
  const { lineWidth: width, lineStyle, plotStyle: kind } = style
  const overPrice =
    indicator.paneId === 'candle_pane' && (kind === 'columns' || kind === 'histogram')
  const opacity = style.opacity * (overPrice ? 0.35 : 1)
  ctx.globalAlpha = opacity
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = width
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash(lineStyle === 'dotted' ? [1, 3] : lineStyle === 'dashed' ? [5, 4] : [])
  ctx.beginPath()
  if (plot.level !== undefined) {
    const y = yAxis.convertToPixel(plot.level)
    ctx.moveTo(0, y)
    ctx.lineTo(bounding.width, y)
    ctx.stroke()
    return
  }

  const { bar } = indicator.extendData()
  const rows = indicator.result
  const base = yAxis.convertToPixel(0)
  const column = kind === 'columns' ? chart.getBarSpace().gapBar : width
  let previousY: number | undefined
  for (let i = start; i < end; i++) {
    const row = rows[i]
    const value = row?.[plot.key]
    if (!row || value === undefined) {
      previousY = undefined
      continue
    }
    const x = xAxis.convertToPixel(i)
    const y = yAxis.convertToPixel(value)
    if (kind === 'columns' || kind === 'histogram') {
      ctx.fillStyle = plotDown(plot, row, bar(i)) ? down : color
      if (plot.coloring === 'macd') {
        const before = rows[i - 1]?.[plot.key]
        const fading = before !== undefined && (value >= 0 ? before > value : before < value)
        ctx.globalAlpha = opacity * (fading ? 0.45 : 1)
      }
      ctx.fillRect(Math.round(x - column / 2), y, column, base - y)
    } else if (kind === 'circles') {
      ctx.moveTo(x + width, y)
      ctx.arc(x, y, width, 0, 2 * Math.PI)
    } else if (kind === 'cross') {
      ctx.moveTo(x - width, y)
      ctx.lineTo(x + width, y)
      ctx.moveTo(x, y - width)
      ctx.lineTo(x, y + width)
    } else {
      if (previousY === undefined) {
        if (rows[i + 1]?.[plot.key] === undefined) {
          ctx.moveTo(x + width / 2, y)
          ctx.arc(x, y, width / 2, 0, 2 * Math.PI)
        }
        ctx.moveTo(x, y)
      } else {
        if (kind === 'stepline') {
          ctx.lineTo(x, previousY)
        }
        ctx.lineTo(x, y)
      }
      previousY = y
    }
  }
  if (kind === 'circles') {
    ctx.fill()
  } else if (kind !== 'columns' && kind !== 'histogram') {
    ctx.stroke()
  }
}

export function drawStudy(props: Draw) {
  const { chart, indicator } = props
  const { traces, levels } = indicator.extendData()
  const range = chart.getVisibleRange()
  const start = Math.max(0, range.realFrom - 1)
  const end = Math.min(indicator.result.length, range.realTo + 1)
  for (const item of traces) {
    if (item.plot.kind === 'fill') {
      band(props, item, levels, start, end)
    } else if (item.style.plotStyle === 'area') {
      band(
        props,
        {
          ...item,
          plot: { ...item.plot, from: item.plot.key, to: '$baseline' },
          style: { ...item.style, opacity: item.style.opacity * 0.22 }
        },
        new Map([['$baseline', 0]]),
        start,
        end
      )
    }
  }
  for (const item of traces) {
    if (item.plot.kind !== 'fill') {
      trace(props, item, start, end)
    }
  }
  return true
}
