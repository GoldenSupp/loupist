import type { Chart, Overlay, OverlayCreate, OverlayEvent } from 'klinecharts'
import { drawingSteps, type Drawing } from '../../../../shared/rpc-contract/chart-params'
import { bucket } from '../../../../shared/chart'
import { markName, pressedAnchor, type Layer } from './chart-drawing-figures'
import type { Anchor, ChartGestures, ChartMarks } from './chart-viewport'
import { pricePane } from './chart-panes'

const draft = 'drawing-draft'

function anchors(overlay: Overlay, count: number): Anchor[] | undefined {
  if (overlay.paneId !== pricePane || overlay.points.length !== count) {
    return
  }
  const result: Anchor[] = []
  for (const { timestamp, value } of overlay.points) {
    if (
      timestamp == null ||
      timestamp < 0 ||
      !Number.isSafeInteger(timestamp) ||
      value == null ||
      !Number.isFinite(value)
    ) {
      return
    }
    result.push({ timestamp, value })
  }
  return result
}

export function drawingGestures(
  chart: Chart,
  node: HTMLElement,
  gestures: ChartGestures,
  axisId: (id: string) => string | undefined,
  layer: (marks: ChartMarks, kind: Drawing['kind']) => Layer,
  refresh: (id: string) => void
) {
  let current: ChartMarks | undefined
  let armed = false
  let temporary = false

  const mode = () => (temporary ? 'weak_magnet' : (current?.magnet ?? 'normal'))
  function setModifier(next: boolean) {
    if (temporary === next) {
      return
    }
    temporary = next
    chart.overrideOverlay({ groupId: 'drawings', mode: mode() })
  }
  function modifier(event: KeyboardEvent | PointerEvent) {
    setModifier(navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey)
  }
  function release() {
    setModifier(false)
  }
  function disarm() {
    if (!armed) {
      return
    }
    armed = false
    chart.removeOverlay({ id: draft })
  }

  // Native magnets use displayed candles. Resolve against the actual OHLC, even on synthetic series.
  function snap(event: OverlayEvent<unknown>, index: number) {
    const { overlay, x, y } = event
    const pane = chart.getSize(pricePane, 'main')
    const point = overlay.points[index]
    if (!current || overlay.paneId !== pricePane || !pane || !point || x == null || y == null) {
      return
    }
    const filter = { paneId: pricePane, yAxisId: axisId(pricePane), absolute: true }
    const position = chart.convertFromPixel([{ x, y: y + pane.top }], filter)
    const p = Array.isArray(position) ? position[0] : position
    if (p?.dataIndex == null || p.value == null) {
      return
    }
    point.value = p.value
    const bar = current.data.bars[p.dataIndex]
    if (!bar || mode() === 'normal') {
      return
    }
    const prices = [bar.open, bar.high, bar.low, bar.close].filter((v): v is number => v != null)
    const pixels = chart.convertToPixel(
      prices.map((value) => ({ value })),
      filter
    )
    if (!Array.isArray(pixels)) {
      return
    }
    let closest = mode() === 'weak_magnet' ? overlay.modeSensitivity : Infinity
    for (const [i, pixel] of pixels.entries()) {
      if (pixel.y == null) {
        continue
      }
      const distance = Math.abs(pixel.y - pane.top - y)
      if (distance <= closest) {
        closest = distance
        point.value = prices[i]
      }
    }
  }

  // 10.1.1 can reassign an unstarted overlay to the hovered pane despite an explicit paneId.
  function arm(event: PointerEvent) {
    modifier(event)
    const marks = current
    if (marks && !marks.pinned && event.type === 'pointerdown' && marks.tool === 'pan') {
      gestures.select()
    }
    if (!marks || marks.pinned || marks.tool === 'pan' || marks.tool === 'select') {
      return
    }
    const pane = chart.getSize(pricePane, 'main')
    const rect = node.getBoundingClientRect()
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top
    if (
      !pane ||
      x < pane.left ||
      y < pane.top ||
      x >= pane.left + pane.width ||
      y >= pane.top + pane.height
    ) {
      if (armed && chart.getOverlays({ id: draft })[0]?.currentStep === 1) {
        disarm()
      }
      return
    }
    if (armed) {
      return
    }
    const kind = marks.tool
    const count = drawingSteps(kind)
    const { layoutRevision } = marks.data
    const extendData = layer(marks, kind)
    armed = true
    chart.createOverlay({
      id: draft,
      groupId: 'drawings',
      paneId: pricePane,
      name: markName(count),
      mode: mode(),
      needDefaultPointFigure: true,
      extendData: () => extendData,
      onDrawing: (event) => snap(event, event.overlay.currentStep - 1),
      onRightClick: ({ preventDefault }) => {
        preventDefault?.()
        disarm()
        gestures.reset()
      },
      onDrawEnd: ({ overlay }) => {
        const points = anchors(overlay, count)
        disarm()
        gestures.reset()
        if (points) {
          const text =
            kind === 'text'
              ? marks.note.trim() || marks.t('investment.chart.note', 'Note')
              : undefined
          gestures.commit({ action: 'draw', kind, points, text, layoutRevision })
        }
      }
    })
  }

  function interactions(d: Drawing): Partial<OverlayCreate> {
    const { id } = d
    let revision: number | undefined
    let moving = false
    return {
      onClick: () => gestures.select(id),
      onSelected: () => gestures.select(id),
      ...(d.author === 'agent'
        ? {
            onMouseEnter: () => gestures.hoverAgent(id),
            onMouseLeave: () => gestures.hoverAgent()
          }
        : {}),
      onPressedMoveStart: () => {
        revision = current?.data.layoutRevision
        moving = false
        gestures.select(id)
      },
      onPressedMoving: (event) => {
        moving = true
        if (event.figure?.type === 'circle') {
          const index = pressedAnchor.get(event.overlay.points)
          if (index !== undefined) {
            snap(event, index)
          }
        }
      },
      onPressedMoveEnd: ({ overlay }) => {
        if (!moving || revision == null) {
          return
        }
        moving = false
        const original = current?.data.drawings.find((row) => row.id === id)
        if (!original || !current) {
          return
        }
        const { tf, layoutRevision } = current.data
        const rollback = () => refresh(overlay.id)
        const points = anchors(overlay, original.points.length)
        if (!points || layoutRevision !== revision) {
          rollback()
          return
        }
        // A vertical edit on a weekly view must preserve the underlying intraday anchor.
        for (const [i, p] of points.entries()) {
          const before = original.points[i]
          if (p.timestamp === bucket(before.timestamp, tf)) {
            p.timestamp = before.timestamp
          }
        }
        gestures.commit({ action: 'draw-update', id, patch: { points }, layoutRevision }, rollback)
      }
    }
  }

  window.addEventListener('keydown', modifier)
  window.addEventListener('keyup', modifier)
  window.addEventListener('blur', release)
  node.addEventListener('pointermove', arm)
  node.addEventListener('pointerdown', arm)
  return {
    paint(marks: ChartMarks) {
      const prev = current
      current = marks
      if (
        prev?.tool !== marks.tool ||
        prev?.note !== marks.note ||
        prev?.data.layoutRevision !== marks.data.layoutRevision ||
        marks.pinned
      ) {
        disarm()
      }
      if (prev?.magnet !== marks.magnet) {
        chart.overrideOverlay({ groupId: 'drawings', mode: mode() })
      }
    },
    mode,
    interactions,
    destroy() {
      window.removeEventListener('keydown', modifier)
      window.removeEventListener('keyup', modifier)
      window.removeEventListener('blur', release)
      node.removeEventListener('pointermove', arm)
      node.removeEventListener('pointerdown', arm)
    }
  }
}
