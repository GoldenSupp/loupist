import {
  registerOverlay,
  type Coordinate,
  type Overlay,
  type OverlayCreateFiguresCallbackParams,
  type OverlayFigure
} from 'klinecharts'
import type { Drawing } from '../../../../shared/rpc-contract/chart-params'
import { priceChangePercent } from '../../../../shared/chart'
import type { Translate } from '@/i18n/use-translate'
import { chartBarCount } from './chart-labels'

export const defaultLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
export const pressedAnchor = new WeakMap<Overlay['points'], number>()
export type Layer = {
  kind: Drawing['kind'] | 'range' | 'event'
  text: string
  color: string
  ink: string
  bg: string
  dashed: boolean
  width: number
  levels: number[]
  decimals: number
  t: Translate
}

function elapsed(ms: number) {
  const minutes = Math.floor(Math.abs(ms) / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor(minutes / 60) % 24
  return (
    [days && `${days}d`, hours && `${hours}h`, minutes % 60 && `${minutes % 60}m`]
      .filter(Boolean)
      .join(' ') || '0m'
  )
}

function figures({
  coordinates,
  overlay,
  bounding,
  xAxis,
  yAxis
}: OverlayCreateFiguresCallbackParams<() => Layer>): OverlayFigure[] {
  const [a, b, c] = coordinates
  if (!a || overlay.paneId !== 'candle_pane') {
    return []
  }
  const [start, end] = overlay.points
  const layer = overlay.extendData()
  const { kind, color, bg, width, dashed, levels, decimals, t } = layer
  const style = dashed ? 'dashed' : 'solid'
  const result: OverlayFigure[] = []
  const line = (p: Coordinate, q: Coordinate) => {
    result.push({
      type: 'line',
      attrs: { coordinates: [p, q] },
      styles: { style, color, size: width, dashedValue: [5, 4] }
    })
  }
  const label = (
    x: number,
    y: number,
    text: string,
    align = x > bounding.width * 0.7 ? 'right' : 'left'
  ) => {
    if (x < 0 || x > bounding.width || y < 0 || y > bounding.height) {
      return
    }
    result.push({
      type: 'text',
      attrs: { x, y: Math.min(bounding.height - 23, Math.max(2, y - 23)), text, align },
      styles: {
        color: `color-mix(in srgb, ${color} 65%, ${layer.ink})`,
        backgroundColor: bg,
        style: 'stroke_fill',
        borderStyle: style,
        borderColor: color,
        borderSize: kind === 'text' ? width : 1,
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
  let text = layer.text
  if (kind === 'level' || (kind === 'ray' && !b)) {
    line({ x: kind === 'level' ? 0 : a.x, y: a.y }, { x: bounding.width, y: a.y })
    text ||= start.value?.toFixed(decimals) ?? ''
  } else if (kind === 'vertical') {
    line({ x: a.x, y: 0 }, { x: a.x, y: bounding.height })
  } else if (b) {
    if (kind === 'extended' || kind === 'ray' || kind === 'channel') {
      const dx = b.x - a.x,
        dy = b.y - a.y
      const span =
        1 +
        (bounding.width + bounding.height + Math.abs(a.x) + Math.abs(a.y)) /
          Math.max(1, Math.abs(dx), Math.abs(dy))
      const extend = (p: Coordinate, factor: number) => ({
        x: p.x + dx * factor,
        y: p.y + dy * factor
      })
      line(kind === 'ray' ? a : extend(a, -span), extend(a, span))
      if (kind === 'channel' && c) {
        line(extend(c, -span), extend(c, span))
      }
    } else if (kind === 'trend') {
      line(a, b)
    } else if (kind === 'fib' && yAxis && start.value != null && end.value != null) {
      line(a, b)
      const left = Math.min(a.x, b.x),
        right = Math.max(a.x, b.x)
      for (const ratio of levels) {
        const value = end.value + (start.value - end.value) * ratio
        const y = yAxis.convertToPixel(value)
        if (!Number.isFinite(y)) {
          continue
        }
        line({ x: left, y }, { x: right, y })
        label(
          Math.min(right, bounding.width),
          y,
          `${Number((ratio * 100).toFixed(4))}% · ${value.toFixed(decimals)}`,
          'right'
        )
      }
    } else if (kind === 'zone' || kind === 'range' || kind === 'ruler') {
      const range = kind === 'range'
      const padding = range ? 2 : 0
      result.push({
        type: 'rect',
        ignoreEvent: range,
        attrs: {
          x: Math.min(a.x, b.x) - padding,
          y: range ? 0 : Math.min(a.y, b.y),
          width: Math.max(1, Math.abs(b.x - a.x) + 2 * padding),
          height: range ? bounding.height : Math.max(1, Math.abs(b.y - a.y))
        },
        styles: {
          style: 'stroke_fill',
          borderStyle: style,
          borderColor: color,
          borderSize: range ? 0 : width,
          color: `color-mix(in srgb, ${color} 12%, transparent)`
        }
      })
      if (
        kind === 'ruler' &&
        start.value != null &&
        end.value != null &&
        start.timestamp != null &&
        end.timestamp != null &&
        xAxis
      ) {
        line(a, b)
        const change = end.value - start.value
        const percent = priceChangePercent(end.value, start.value)
        const count = Math.abs(xAxis.convertFromPixel(b.x) - xAxis.convertFromPixel(a.x))
        const duration = elapsed(end.timestamp - start.timestamp)
        const delta = `${change > 0 ? '+' : ''}${change.toFixed(decimals)} (${percent == null ? '—' : `${percent.toFixed(2)}%`})`
        label(
          (a.x + b.x) / 2,
          Math.min(a.y, b.y),
          `${delta} · ${chartBarCount(t, count)} · ${duration}`,
          'center'
        )
      }
    }
  }
  if (text) {
    const x = kind === 'level' ? 8 : a.x
    label(x, kind === 'event' ? bounding.height - 3 : a.y, text)
  }
  return result
}

export function markName(anchors: number) {
  return `loupistMark${anchors}`
}

for (const count of [1, 2, 3]) {
  registerOverlay<() => Layer>({
    name: markName(count),
    totalStep: count + 1,
    createPointFigures: figures,
    performEventPressedMove: ({ points, performPointIndex }) => {
      pressedAnchor.set(points, performPointIndex)
    }
  })
}
