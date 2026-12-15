import type { IndicatorDrawParams } from 'klinecharts'
import type { PlotDef, plotStyle } from '../../../../shared/chart-compute'
import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'
import { background, markers, traceColor } from './chart-script-visuals'
import { plotDown, type ViewportRow } from './chart-viewport'

export type Trace = {
  plot: PlotDef
  style: ReturnType<typeof plotStyle>
  color: string
  colorKey?: string
  down: string
}
export type Layer = {
  rows: () => ViewportRow[]
  bar: (i: number) => ChartBar | undefined
  levels: Map<string, number>
  behindCandles: boolean
  traces: Trace[]
}
export type Draw = IndicatorDrawParams<ViewportRow, number, () => Layer>

function band(
  { ctx, xAxis, yAxis, bounding, indicator }: Draw,
  item: Trace,
  levels: Layer['levels'],
  start: number,
  end: number
) {
  const { plot, color, down, style } = item
  if (!plot.from || !plot.to) {
    return
  }
  const first = levels.get(plot.from)
  const second = levels.get(plot.to)
  const y = (v: number) => yAxis.convertToPixel(v)
  ctx.globalAlpha = style.opacity
  ctx.fillStyle = color
  const dynamic = item.colorKey && indicator.result[0]?.[item.colorKey] !== undefined
  if (first !== undefined && second !== undefined && !dynamic) {
    ctx.fillRect(0, y(first), bounding.width, y(second) - y(first))
    return
  }
  let tint = color
  let rise = new Path2D()
  const fall = new Path2D()
  let prev: { x: number; a: number; b: number } | undefined
  for (let i = start; i < end; i++) {
    const row = indicator.result[i]
    const from = first ?? row?.[plot.from]
    const to = second ?? row?.[plot.to]
    if (from === undefined || to === undefined || (dynamic && !row)) {
      prev = undefined
      continue
    }
    const x = xAxis.convertToPixel(i)
    const a = y(from)
    const b = y(to)
    const next = traceColor(item, row)
    if (next !== tint) {
      shade(rise, tint)
      rise = new Path2D()
      tint = next
    }
    if (end - start === 1) {
      const left = xAxis.convertToPixel(i - 0.5)
      ctx.fillStyle = plot.coloring === 'cloud' && a > b ? down : tint
      ctx.fillRect(left, a, xAxis.convertToPixel(i + 0.5) - left, b - a)
    } else if (prev) {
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
  shade(rise, tint)
  if (plot.coloring === 'cloud') {
    shade(fall, down)
  }
}

function trace(
  { ctx, chart, xAxis, yAxis, bounding, indicator }: Draw,
  item: Trace,
  start: number,
  end: number
) {
  const { plot, color, down, style } = item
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
  let previousX = 0
  let tint = color
  const flush = () => {
    if (kind === 'circles') {
      ctx.fill()
    } else if (kind !== 'columns' && kind !== 'histogram') {
      ctx.stroke()
    }
  }
  for (let i = start; i < end; i++) {
    const row = rows[i]
    const value = row?.[plot.key]
    if (!row || value === undefined) {
      previousY = undefined
      continue
    }
    const x = xAxis.convertToPixel(i)
    const y = yAxis.convertToPixel(value)
    const next = traceColor(item, row)
    if (kind === 'columns' || kind === 'histogram') {
      ctx.fillStyle = plotDown(plot, row, bar(i)) ? down : next
      if (plot.coloring === 'macd') {
        const before = rows[i - 1]?.[plot.key]
        const fading = before !== undefined && (value >= 0 ? before > value : before < value)
        ctx.globalAlpha = opacity * (fading ? 0.45 : 1)
      }
      ctx.fillRect(Math.round(x - column / 2), y, column, base - y)
      continue
    }
    if (next !== tint) {
      flush()
      ctx.beginPath()
      tint = next
      ctx.fillStyle = tint
      ctx.strokeStyle = tint
      if (previousY !== undefined) {
        ctx.moveTo(previousX, previousY)
      }
    }
    if (kind === 'circles') {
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
      previousX = x
      previousY = y
    }
  }
  flush()
}

export function drawStudy(props: Draw) {
  const { chart, indicator } = props
  if (!indicator.result.length) {
    return true
  }
  const { traces, levels, behindCandles } = indicator.extendData()
  const range = chart.getVisibleRange()
  const start = Math.max(0, range.realFrom - 1)
  const end = Math.min(indicator.result.length, range.realTo + 1)
  if (behindCandles) {
    props.ctx.save()
    props.ctx.globalCompositeOperation = 'destination-over'
  }
  for (const item of traces) {
    if (item.plot.kind === 'fill') {
      band(props, item, levels, start, end)
    } else if (item.plot.kind === 'plot' && item.style.plotStyle === 'area') {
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
  if (behindCandles) {
    props.ctx.restore()
  }
  for (const item of traces) {
    if (item.plot.kind === 'background') {
      background(props, item, start, end)
    } else if (item.plot.kind === 'plot' || item.plot.kind === 'hline') {
      trace(props, item, start, end)
    }
  }
  for (const item of traces) {
    if (item.plot.kind === 'shape' || item.plot.kind === 'char') {
      markers(props, item, start, end)
    }
  }
  return true
}
