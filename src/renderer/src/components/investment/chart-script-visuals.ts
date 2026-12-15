import type { PlotDef } from '../../../../shared/chart-compute/model'
import type { Draw, Trace } from './chart-plot-drawing'
import { packedColor, type ViewportRow } from './chart-viewport'

export function traceColor(trace: Trace, row: ViewportRow) {
  return (trace.colorKey && packedColor(row?.[trace.colorKey])) ?? trace.color
}

export function background(
  { ctx, indicator, xAxis, bounding }: Draw,
  item: Trace,
  start: number,
  end: number
) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.globalAlpha = item.style.opacity
  for (let i = start; i < end; i++) {
    const row = indicator.result[i]
    if (row?.[item.plot.key] === undefined) {
      continue
    }
    ctx.fillStyle = traceColor(item, row)
    const left = xAxis.convertToPixel(i - 0.5)
    ctx.fillRect(left, 0, xAxis.convertToPixel(i + 0.5) - left, bounding.height)
  }
  ctx.restore()
}

function shape(
  ctx: CanvasRenderingContext2D,
  kind: PlotDef['shape'],
  x: number,
  y: number,
  r: number
) {
  ctx.beginPath()
  switch (kind) {
    case 'square':
      ctx.rect(x - r, y - r, 2 * r, 2 * r)
      break
    case 'diamond':
      ctx.moveTo(x, y - r)
      ctx.lineTo(x + r, y)
      ctx.lineTo(x, y + r)
      ctx.lineTo(x - r, y)
      break
    case 'cross': {
      const w = r / 3
      ctx.rect(x - r, y - w, 2 * r, 2 * w)
      ctx.rect(x - w, y - r, 2 * w, 2 * r)
      break
    }
    case 'arrowup':
    case 'arrowdown':
    case 'triangleup':
    case 'triangledown': {
      const dy = kind.endsWith('up') ? r : -r
      const arrow = kind.startsWith('arrow')
      const base = arrow ? y : y + dy
      ctx.moveTo(x, y - dy)
      ctx.lineTo(x + r, base)
      if (arrow) {
        ctx.lineTo(x + r / 3, y)
        ctx.lineTo(x + r / 3, y + dy)
        ctx.lineTo(x - r / 3, y + dy)
        ctx.lineTo(x - r / 3, y)
      }
      ctx.lineTo(x - r, base)
      break
    }
    case 'circle':
    case undefined:
      ctx.arc(x, y, r, 0, 2 * Math.PI)
  }
  ctx.fill()
}

export function markers(
  { ctx, chart, indicator, xAxis, yAxis, bounding }: Draw,
  item: Trace,
  start: number,
  end: number
) {
  const { plot, style } = item
  const bars = chart.getDataList()
  const location = plot.location ?? 'abovebar'
  const bottom = location === 'belowbar' || location === 'bottom'
  const anchored =
    indicator.extendData().behindCandles && (location === 'abovebar' || location === 'belowbar')
  const r = style.lineWidth + 2
  const padding = r + 5
  ctx.globalAlpha = style.opacity
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 12px Geist'
  for (let i = start; i < end; i++) {
    const row = indicator.result[i]
    const value = row?.[plot.key]
    if (value === undefined) {
      continue
    }
    const x = xAxis.convertToPixel(i)
    const bar = bars[i]
    let y = bottom ? bounding.height - padding : padding
    if (location === 'absolute') {
      y = yAxis.convertToPixel(value)
    } else if (anchored && bar) {
      y = bottom
        ? yAxis.convertToPixel(bar.low) + padding
        : yAxis.convertToPixel(bar.high) - padding
    }
    ctx.fillStyle = traceColor(item, row)
    if (plot.kind === 'char') {
      ctx.fillText(plot.char ?? '', x, y)
    } else {
      shape(ctx, plot.shape, x, y, r)
    }
  }
}
