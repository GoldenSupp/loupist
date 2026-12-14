import type { Translate } from '@/i18n/use-translate'
import type { WorldEdge, WorldNode } from '../../../../../shared/loupist/world-query'
import { drawWorldNodeCard } from './world-canvas-card-painter'
import type { WorldLayoutPositions } from './world-canvas-layout-protocol'
import {
  roundedRectPath,
  truncateCanvasText,
  type WorldCanvasContext
} from './world-canvas-primitives'
import type { WorldCanvasTheme } from './world-canvas-theme'
import {
  clipLineToCardRect,
  computeWorldLod,
  edgeControlPoint,
  measureWorldCard,
  type WorldCamera,
  type WorldCardSize
} from './world-canvas-viewport'

export type WorldCanvasDrawInput = {
  width: number
  height: number
  dpr: number
  camera: WorldCamera
  theme: WorldCanvasTheme
  nodes: readonly WorldNode[]
  edges: readonly WorldEdge[]
  displayLabels: ReadonlyMap<string, string>
  positions: WorldLayoutPositions
  sizes: ReadonlyMap<string, WorldCardSize>
  curveOffsets: ReadonlyMap<string, number>
  selectedItem: { kind: 'node' | 'edge'; id: string } | null
  hoveredItem: { kind: 'node' | 'edge'; id: string } | null
  t: Translate
}

/** Renders the complete 2D World topology, edges, and CJK-capable financial cards. */
export function drawWorldCanvas(ctx: WorldCanvasContext, input: WorldCanvasDrawInput): void {
  const { width, height, dpr, camera, theme, nodes, edges, positions, sizes } = input
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = theme.background
  ctx.fillRect(0, 0, width, height)

  const lod = computeWorldLod(camera.zoom, edges.length)
  if (lod.showGrid) {
    drawDotGrid(ctx, width, height, camera, theme)
  }

  ctx.translate(width / 2, height / 2)
  ctx.scale(camera.zoom, camera.zoom)
  ctx.translate(-camera.x, -camera.y)

  const { focusNodeId, focusEdgeId, connectedNodes } = collectFocusNeighborhood(input)
  const edgePills: EdgePillDescriptor[] = []
  for (const edge of edges) {
    const pill = drawWorldEdge(ctx, edge, input, focusNodeId, focusEdgeId)
    if (pill) {
      edgePills.push(pill)
    }
  }
  for (const node of nodes) {
    const pos = positions[node.id]
    if (!pos) {
      continue
    }
    const dimmed = connectedNodes.size > 0 && !connectedNodes.has(node.id)
    drawWorldNodeCard(
      ctx,
      node,
      pos,
      sizes.get(node.id) ?? measureWorldCard(node),
      input,
      lod,
      dimmed
    )
  }
  drawFocusedEdgePills(ctx, edgePills, input.theme)
  ctx.restore()
}

type EdgePillDescriptor = {
  edge: WorldEdge
  start: { x: number; y: number }
  ctrl: { x: number; y: number }
  end: { x: number; y: number }
  contested: boolean
  hovered: boolean
}

function collectFocusNeighborhood(input: WorldCanvasDrawInput): {
  focusNodeId: string | null
  focusEdgeId: string | null
  connectedNodes: Set<string>
} {
  const focus = input.hoveredItem ?? input.selectedItem
  const focusNodeId = focus?.kind === 'node' ? focus.id : null
  const focusEdgeId = focus?.kind === 'edge' ? focus.id : null
  const connectedNodes = new Set<string>()
  if (focusNodeId) {
    connectedNodes.add(focusNodeId)
    for (const edge of input.edges) {
      if (edge.from === focusNodeId) {
        connectedNodes.add(edge.to)
      }
      if (edge.to === focusNodeId) {
        connectedNodes.add(edge.from)
      }
    }
  } else if (focusEdgeId) {
    const edge = input.edges.find((candidate) => candidate.id === focusEdgeId)
    if (edge) {
      connectedNodes.add(edge.from)
      connectedNodes.add(edge.to)
    }
  }
  return { focusNodeId, focusEdgeId, connectedNodes }
}

function drawDotGrid(
  ctx: WorldCanvasContext,
  width: number,
  height: number,
  camera: WorldCamera,
  theme: WorldCanvasTheme
): void {
  const step = 36 * camera.zoom
  if (step < 14) {
    return
  }
  const offsetX = (((width / 2 - camera.x * camera.zoom) % step) + step) % step
  const offsetY = (((height / 2 - camera.y * camera.zoom) % step) + step) % step
  ctx.save()
  ctx.fillStyle = theme.border
  for (let x = offsetX; x < width; x += step) {
    for (let y = offsetY; y < height; y += step) {
      ctx.fillRect(x, y, 1.5, 1.5)
    }
  }
  ctx.restore()
}

function drawWorldEdge(
  ctx: WorldCanvasContext,
  edge: WorldEdge,
  input: WorldCanvasDrawInput,
  focusNodeId: string | null,
  focusEdgeId: string | null
): EdgePillDescriptor | null {
  const { fromPos, toPos } = {
    fromPos: input.positions[edge.from],
    toPos: input.positions[edge.to]
  }
  if (!fromPos || !toPos) {
    return null
  }
  const fromSize = input.sizes.get(edge.from) ?? { width: 32, height: 32, radius: 16 }
  const toSize = input.sizes.get(edge.to) ?? { width: 32, height: 32, radius: 16 }
  const ctrl = edgeControlPoint(fromPos, toPos, input.curveOffsets.get(edge.id) ?? 0)
  const start = clipLineToCardRect(
    fromPos.x,
    fromPos.y,
    fromSize.width,
    fromSize.height,
    ctrl.x,
    ctrl.y
  )
  const end = clipLineToCardRect(toPos.x, toPos.y, toSize.width, toSize.height, ctrl.x, ctrl.y)

  const selected = input.selectedItem?.kind === 'edge' && input.selectedItem.id === edge.id
  const hovered = input.hoveredItem?.kind === 'edge' && input.hoveredItem.id === edge.id
  const touchesNode = focusNodeId !== null && (edge.from === focusNodeId || edge.to === focusNodeId)
  const active = selected || hovered || touchesNode
  const dimmed = (focusNodeId !== null || focusEdgeId !== null) && !active
  const contested = edge.contestedCount > 0

  ctx.save()
  ctx.globalAlpha = dimmed ? 0.16 : active ? 1 : 0.72
  ctx.strokeStyle = contested
    ? input.theme.warning
    : active
      ? input.theme.edgeActiveStroke
      : input.theme.edgeStroke
  const baseW =
    edge.kind === 'meta' ? 1.3 + Math.min(2.4, Math.log2(edge.evidenceCount + 1) * 0.65) : 1.25
  ctx.lineWidth = (active ? baseW + 0.75 : baseW) / Math.max(0.75, Math.min(1, input.camera.zoom))
  if (contested) {
    ctx.setLineDash([5, 4])
  }
  ctx.beginPath()
  ctx.moveTo(start.x, start.y)
  ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y)
  ctx.stroke()
  ctx.setLineDash([])

  const angle = Math.atan2(end.y - ctrl.y, end.x - ctrl.x)
  ctx.fillStyle = ctx.strokeStyle
  ctx.beginPath()
  ctx.moveTo(end.x, end.y)
  ctx.lineTo(end.x - 7 * Math.cos(angle - Math.PI / 7), end.y - 7 * Math.sin(angle - Math.PI / 7))
  ctx.lineTo(end.x - 7 * Math.cos(angle + Math.PI / 7), end.y - 7 * Math.sin(angle + Math.PI / 7))
  ctx.closePath()
  ctx.fill()

  ctx.restore()
  return selected || hovered ? { edge, start, ctrl, end, contested, hovered } : null
}

function drawFocusedEdgePills(
  ctx: WorldCanvasContext,
  pills: readonly EdgePillDescriptor[],
  theme: WorldCanvasTheme
): void {
  if (pills.length === 0) {
    return
  }
  const ordered =
    pills.length > 1 ? [...pills].sort((a, b) => Number(b.hovered) - Number(a.hovered)) : pills
  const placed: { x1: number; y1: number; x2: number; y2: number }[] = []
  ctx.save()
  for (const pill of ordered) {
    const { edge, start, ctrl, end, contested } = pill
    const midX = 0.25 * start.x + 0.5 * ctrl.x + 0.25 * end.x
    const midY = 0.25 * start.y + 0.5 * ctrl.y + 0.25 * end.y
    const labelText = edge.kind === 'meta' ? `${edge.label} · ${edge.evidenceCount}` : edge.label
    ctx.font = `500 10px ${theme.fontSans}`
    const pillW = Math.min(150, ctx.measureText(labelText).width) + 12
    const rect = { x1: midX - pillW / 2, y1: midY - 9, x2: midX + pillW / 2, y2: midY + 9 }
    const overlaps = placed.some(
      (prev) =>
        !(
          rect.x2 + 4 < prev.x1 ||
          rect.x1 - 4 > prev.x2 ||
          rect.y2 + 4 < prev.y1 ||
          rect.y1 - 4 > prev.y2
        )
    )
    if (overlaps) {
      continue
    }
    placed.push(rect)
    roundedRectPath(ctx, rect.x1, rect.y1, pillW, 18, 9)
    ctx.fillStyle = theme.card
    ctx.fill()
    ctx.strokeStyle = contested ? theme.warningBorder : theme.border
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = contested ? theme.warningText : theme.mutedForeground
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(truncateCanvasText(ctx, labelText, pillW - 10), midX, midY + 0.5)
  }
  ctx.restore()
}
