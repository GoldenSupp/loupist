import {
  init,
  dispose,
  registerOverlay,
  type Chart,
  type KLineData,
  type OverlayFigure,
  type PeriodType
} from 'klinecharts'
import type { ChartView } from '../../../../shared/chart'
import { colors, style } from './chart-theme'
import { bucket } from '../../../../shared/chart'
import type { Drawing, ChartBar, Timeframe } from '../../../../shared/rpc-contract/chart-params'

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

type Anchor = Drawing['points'][number]
export function paint(
  chart: Chart,
  node: HTMLElement,
  data: ChartView,
  agents: boolean,
  range?: [number, number]
) {
  chart.removeOverlay()
  const { blue, amber, ink, bg, up, down } = colors(node)
  const add = (
    kind: Layer['kind'],
    points: Anchor[],
    text: string,
    color: string,
    agent = false
  ) => {
    chart.createOverlay({
      name: 'loupistMark',
      lock: true,
      points,
      extendData: { text, kind, color, bg, agent }
    })
  }
  const first = data.bars[0],
    last = data.bars.at(-1)
  if (!first || !last) {
    return
  }
  if (range) {
    add(
      'range',
      range.map((timestamp) => ({ timestamp, value: last.close })),
      '',
      blue
    )
  }
  for (const event of data.events) {
    const day = Date.parse(event.eventDate)
    const bar = data.bars.find(
      (row) => row.timestamp >= bucket(day, data.tf) && row.timestamp < day + 86400000
    )
    if (bar) {
      add('event', [{ timestamp: bar.timestamp, value: bar.close }], 'E', ink)
    }
  }
  for (const d of data.drawings) {
    const agent = d.author === 'agent'
    if (agent && !agents) {
      continue
    }
    const color = d.kind === 'buy' ? up : d.kind === 'sell' ? down : agent ? amber : blue
    const points = d.points.map((p) => ({ ...p, timestamp: bucket(p.timestamp, data.tf) }))
    const title =
      d.text ??
      (['level', 'ray'].includes(d.kind) ? d.points[0].value.toFixed(2) : d.kind.toUpperCase())
    const prefix = d.kind === 'buy' ? '▲ ' : d.kind === 'sell' ? '▼ ' : ''
    add(
      d.kind,
      points,
      agent ? `Agent · ${prefix}${title}` : d.kind === 'trend' || d.kind === 'zone' ? '' : title,
      color,
      agent
    )
  }
}

function candle(bar: ChartBar): KLineData {
  const { timestamp, open, high, low, close, volume } = bar
  return { timestamp, open: open!, high: high!, low: low!, close, volume: volume ?? undefined }
}
export function mountChart(
  node: HTMLElement,
  data: ChartView,
  hover: (i: number) => void,
  repaint: () => void
) {
  const chart = init(node, { timezone: 'UTC', hotkey: { enabled: false } })
  if (!chart) {
    throw new Error('Chart unavailable')
  }
  style(chart, node)
  let bars = data.bars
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
  chart.setSymbol({
    ticker: data.objectRef.id,
    pricePrecision: Math.max(
      2,
      ...bars.map((b) => Math.min(8, String(b.close).split('.')[1]?.length ?? 0))
    )
  })
  chart.setPeriod({ type: periods[data.tf], span: Number.parseInt(data.tf, 10) })
  chart.setOffsetRightDistance(52)
  chart.setBarSpace(8)
  chart.subscribeAction('onCrosshairChange', (event) => {
    if (event && typeof event === 'object' && 'x' in event && typeof event.x === 'number') {
      const p = chart.convertFromPixel([{ x: event.x }])
      if (Array.isArray(p)) {
        hover(p[0]?.dataIndex ?? -1)
      }
    }
  })
  const resize = new ResizeObserver(() => {
    if (node.clientWidth && node.clientHeight) {
      const atTail = chart.getVisibleRange().to >= bars.length
      chart.resize()
      if (atTail) {
        chart.scrollToRealTime()
      }
    }
  })
  resize.observe(node)
  const theme = new MutationObserver(() => {
    style(chart, node)
    repaint()
  })
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  return {
    chart,
    update(next: ChartBar[]) {
      if (bars === next) {
        return
      }
      const index = bars.length - 1
      const tail = next[index]
      const compatible =
        tail &&
        bars[index].timestamp === tail.timestamp &&
        bars.every(
          (b, i) =>
            i === index ||
            (['timestamp', 'open', 'high', 'low', 'close', 'volume'] as const).every(
              (key) => b[key] === next[i][key]
            )
        )
      bars = next
      if (compatible && push) {
        for (const row of bars.slice(index)) {
          push(candle(row))
        }
      } else {
        chart.resetData()
      }
    },
    destroy() {
      theme.disconnect()
      resize.disconnect()
      dispose(chart)
    }
  }
}
