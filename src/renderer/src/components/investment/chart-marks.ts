import { registerOverlay, type Chart, type OverlayFigure } from 'klinecharts'
import type { ChartBar, Drawing } from '../../../../shared/rpc-contract/chart-params'
import { bucket } from '../../../../shared/chart'
import { colors } from './chart-theme'
import type { Anchor, ChartMarks } from './chart-viewport'

type Layer = {
  kind: Drawing['kind'] | 'range' | 'event'
  text: string
  color: string
  bg: string
  agent: boolean
}
registerOverlay<Layer>({
  name: 'loupistMark',
  totalStep: 2,
  createPointFigures: ({ coordinates, overlay, bounding }) => {
    const [a, b] = coordinates
    const { kind, text, color, bg, agent } = overlay.extendData
    const figures: OverlayFigure[] = []
    if (!a) {
      return figures
    }
    const style = agent ? 'dashed' : 'solid'
    if ((kind === 'zone' || kind === 'range') && b) {
      const range = kind === 'range'
      figures.push({
        type: 'rect',
        attrs: {
          x: Math.min(a.x, b.x) - 2,
          y: range ? 0 : Math.min(a.y, b.y),
          width: Math.abs(b.x - a.x) + 4,
          height: range ? bounding.height : Math.abs(b.y - a.y)
        },
        styles: {
          style: 'stroke_fill',
          borderStyle: style,
          borderColor: color,
          borderSize: range ? 0 : 1,
          color: `color-mix(in srgb, ${color} 12%, transparent)`
        }
      })
    } else if (kind === 'level' || kind === 'ray' || (kind === 'trend' && b)) {
      figures.push({
        type: 'line',
        attrs: {
          coordinates:
            kind === 'trend'
              ? [a, b]
              : [
                  { x: kind === 'level' ? 0 : a.x, y: a.y },
                  { x: bounding.width, y: a.y }
                ]
        },
        styles: { style, color, size: 1.5, dashedValue: [5, 4] }
      })
    }
    if (
      text &&
      (kind === 'level' || (a.x >= 0 && a.x <= bounding.width)) &&
      (kind === 'event' || (a.y >= 0 && a.y <= bounding.height))
    ) {
      const x = kind === 'level' ? 8 : a.x
      const y =
        kind === 'event'
          ? bounding.height - 26
          : Math.min(bounding.height - 24, Math.max(2, a.y - 24))
      figures.push({
        type: 'text',
        attrs: { x, y, text, align: x > bounding.width * 0.7 ? 'right' : 'left' },
        styles: {
          color,
          backgroundColor: bg,
          style: 'stroke_fill',
          borderColor: color,
          borderSize: 1,
          borderRadius: 4,
          size: 11,
          family: 'Geist',
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 3,
          paddingBottom: 3
        }
      })
    }
    return figures
  }
})

function atOrAfter(bars: ChartBar[], timestamp: number) {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (bars[mid].timestamp < timestamp) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return bars[lo]
}

export function chartMarks(chart: Chart, node: HTMLElement) {
  let previous: ChartMarks | undefined
  let active = new Map<string, string>()
  let palette = colors(node)
  let precision = chart.getSymbol()?.pricePrecision

  function paint(marks: ChartMarks) {
    const { data, agents, range, draft } = marks
    const { events, drawings, bars, tf } = data
    const old = previous?.data
    const decimals = chart.getSymbol()?.pricePrecision ?? 2
    if (
      previous &&
      old &&
      old.tf === tf &&
      old.drawings === drawings &&
      old.events === events &&
      old.bars[0]?.timestamp === bars[0]?.timestamp &&
      old.bars.at(-1)?.timestamp === bars.at(-1)?.timestamp &&
      precision === decimals &&
      previous.agents === agents &&
      previous.draft === draft &&
      previous.range?.[0] === range?.[0] &&
      previous.range?.[1] === range?.[1]
    ) {
      return
    }
    precision = decimals
    previous = marks
    const { blue, amber, ink, bg, up, down } = palette
    const next = new Map<string, string>()
    function add(
      id: string,
      kind: Layer['kind'],
      points: Anchor[],
      text: string,
      color: string,
      agent = false
    ) {
      const extendData = { text, kind, color, bg, agent }
      const key = JSON.stringify([points, extendData])
      next.set(id, key)
      if (active.get(id) === key) {
        return
      }
      const overlay = { id, name: 'loupistMark', lock: true, points, extendData }
      if (active.has(id)) {
        chart.overrideOverlay(overlay)
      } else {
        chart.createOverlay(overlay)
      }
    }
    if (range) {
      add(
        'range',
        'range',
        range.map((timestamp) => ({ timestamp, value: 0 })),
        '',
        blue
      )
    }
    for (const [i, event] of events.entries()) {
      const day = Date.parse(event.eventDate)
      const bar = atOrAfter(bars, bucket(day, tf))
      if (bar && bar.timestamp < day + 86400000) {
        add(`event-${i}`, 'event', [{ timestamp: bar.timestamp, value: 0 }], 'E', ink)
      }
    }
    for (const d of draft ? [...drawings, draft] : drawings) {
      const agent = d.author === 'agent'
      if (agent && !agents) {
        continue
      }
      const color = d.kind === 'buy' ? up : d.kind === 'sell' ? down : agent ? amber : blue
      const points = d.points.map((p) => ({ ...p, timestamp: bucket(p.timestamp, tf) }))
      const title =
        d.text ??
        (['level', 'ray'].includes(d.kind)
          ? d.points[0].value.toFixed(decimals)
          : d.kind.toUpperCase())
      const prefix = d.kind === 'buy' ? '▲ ' : d.kind === 'sell' ? '▼ ' : ''
      add(
        `drawing-${d.id}`,
        d.kind,
        points,
        agent ? `Agent · ${prefix}${title}` : d.kind === 'trend' || d.kind === 'zone' ? '' : title,
        color,
        agent
      )
    }
    for (const id of active.keys()) {
      if (!next.has(id)) {
        chart.removeOverlay({ id })
      }
    }
    active = next
  }
  return {
    paint,
    refreshTheme() {
      palette = colors(node)
      if (previous) {
        const marks = previous
        previous = undefined
        paint(marks)
      }
    }
  }
}
