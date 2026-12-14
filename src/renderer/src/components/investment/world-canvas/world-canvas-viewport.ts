import type { WorldEdge, WorldNode } from '../../../../../shared/loupist/world-query'
import type { WorldLayoutPositions } from './world-canvas-layout-protocol'

export type WorldCamera = { x: number; y: number; zoom: number }
export type WorldCardSize = { width: number; height: number }
export type WorldLod = {
  showCardMeta: boolean
  showSubLabels: boolean
  showAllEdgeLabels: boolean
  showGrid: boolean
}

export const MIN_WORLD_ZOOM = 0.25
export const MAX_WORLD_ZOOM = 2.5

export function clampZoom(zoom: number): number {
  return Math.min(MAX_WORLD_ZOOM, Math.max(MIN_WORLD_ZOOM, zoom))
}

function visualTextWidthScore(text: string): number {
  let score = 0
  for (const ch of text) {
    score += ch.charCodeAt(0) > 0x2e7f ? 1.85 : 1
  }
  return score
}

/** Measures deterministic card dimensions for layout and hit-testing. */
export function measureWorldCard(node: WorldNode, displayLabel?: string): WorldCardSize {
  const score = visualTextWidthScore(displayLabel ?? node.label)
  if (node.kind === 'supernode') {
    const width = Math.min(284, Math.max(244, 178 + Math.round(score * 3.1)))
    return { width, height: 96 }
  }
  const width = Math.min(242, Math.max(198, 148 + Math.round(score * 3.2)))
  return { width, height: 74 }
}

export function screenToWorld(
  sx: number,
  sy: number,
  camera: WorldCamera,
  width: number,
  height: number
): { x: number; y: number } {
  return {
    x: (sx - width / 2) / camera.zoom + camera.x,
    y: (sy - height / 2) / camera.zoom + camera.y
  }
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: WorldCamera,
  width: number,
  height: number
): { x: number; y: number } {
  return {
    x: (wx - camera.x) * camera.zoom + width / 2,
    y: (wy - camera.y) * camera.zoom + height / 2
  }
}

/** Fits all cards inside the viewport with comfortable outer padding. */
export function fitCameraToNodes(
  nodes: readonly WorldNode[],
  positions: WorldLayoutPositions,
  sizes: ReadonlyMap<string, WorldCardSize>,
  width: number,
  height: number,
  padding = 48
): WorldCamera {
  if (nodes.length === 0 || width <= 0 || height <= 0) {
    return { x: 0, y: 0, zoom: 1 }
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const node of nodes) {
    const pos = positions[node.id]
    if (!pos) {
      continue
    }
    const size = sizes.get(node.id) ?? measureWorldCard(node)
    minX = Math.min(minX, pos.x - size.width / 2)
    maxX = Math.max(maxX, pos.x + size.width / 2)
    minY = Math.min(minY, pos.y - size.height / 2)
    maxY = Math.max(maxY, pos.y + size.height / 2)
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, zoom: 1 }
  }
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const availW = Math.max(80, width - padding * 2)
  const availH = Math.max(80, height - padding * 2)
  const zoom = clampZoom(Math.min(availW / spanX, availH / spanY, 1.15))
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    zoom
  }
}

/** Zooms camera around a pointer coordinate without jumping. */
export function zoomAtPoint(
  camera: WorldCamera,
  factor: number,
  pointerX: number,
  pointerY: number,
  width: number,
  height: number
): WorldCamera {
  const nextZoom = clampZoom(camera.zoom * factor)
  if (nextZoom === camera.zoom) {
    return camera
  }
  const worldBefore = screenToWorld(pointerX, pointerY, camera, width, height)
  return {
    x: worldBefore.x - (pointerX - width / 2) / nextZoom,
    y: worldBefore.y - (pointerY - height / 2) / nextZoom,
    zoom: nextZoom
  }
}

export function computeWorldLod(zoom: number, edgeCount: number): WorldLod {
  return {
    showCardMeta: zoom >= 0.54,
    showSubLabels: zoom >= 0.62,
    showAllEdgeLabels: zoom >= 0.85 && edgeCount <= 28,
    showGrid: zoom >= 0.45
  }
}

/** Offsets parallel/bidirectional edges smoothly so multiple links stay legible. */
export function computeEdgeCurveOffsets(edges: readonly WorldEdge[]): Map<string, number> {
  const groups = new Map<string, WorldEdge[]>()
  for (const edge of edges) {
    const pairKey = edge.from < edge.to ? `${edge.from}\0${edge.to}` : `${edge.to}\0${edge.from}`
    const bucket = groups.get(pairKey) ?? []
    bucket.push(edge)
    groups.set(pairKey, bucket)
  }
  const offsets = new Map<string, number>()
  for (const bucket of groups.values()) {
    if (bucket.length === 1) {
      offsets.set(bucket[0].id, 0)
      continue
    }
    const step = 28
    for (let i = 0; i < bucket.length; i += 1) {
      const edge = bucket[i]
      const raw = (i - (bucket.length - 1) / 2) * step
      const direction = edge.from <= edge.to ? 1 : -1
      offsets.set(edge.id, raw * direction)
    }
  }
  return offsets
}

export function edgeControlPoint(
  from: { x: number; y: number },
  to: { x: number; y: number },
  curveOffset: number
): { x: number; y: number } {
  const mx = (from.x + to.x) / 2
  const my = (from.y + to.y) / 2
  if (curveOffset === 0) {
    return { x: mx, y: my }
  }
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  return {
    x: mx + (-dy / len) * curveOffset,
    y: my + (dx / len) * curveOffset
  }
}

/** Finds where a ray from `(cx, cy)` toward `(targetX, targetY)` exits the card rectangle. */
export function clipLineToCardRect(
  cx: number,
  cy: number,
  width: number,
  height: number,
  targetX: number,
  targetY: number
): { x: number; y: number } {
  const dx = targetX - cx
  const dy = targetY - cy
  if (dx === 0 && dy === 0) {
    return { x: cx, y: cy }
  }
  const hw = width / 2
  const hh = height / 2
  const tx = dx === 0 ? Infinity : hw / Math.abs(dx)
  const ty = dy === 0 ? Infinity : hh / Math.abs(dy)
  const t = Math.min(tx, ty, 1)
  return { x: cx + dx * t, y: cy + dy * t }
}

export function hitTestWorldNode(
  wx: number,
  wy: number,
  nodes: readonly WorldNode[],
  positions: WorldLayoutPositions,
  sizes: ReadonlyMap<string, WorldCardSize>
): WorldNode | null {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i]
    const pos = positions[node.id]
    if (!pos) {
      continue
    }
    const size = sizes.get(node.id) ?? measureWorldCard(node)
    if (
      wx >= pos.x - size.width / 2 &&
      wx <= pos.x + size.width / 2 &&
      wy >= pos.y - size.height / 2 &&
      wy <= pos.y + size.height / 2
    ) {
      return node
    }
  }
  return null
}

export function hitTestWorldEdge(
  wx: number,
  wy: number,
  edges: readonly WorldEdge[],
  positions: WorldLayoutPositions,
  sizes: ReadonlyMap<string, WorldCardSize>,
  curveOffsets: ReadonlyMap<string, number>,
  toleranceWorld: number
): WorldEdge | null {
  let best: WorldEdge | null = null
  let bestDistSq = toleranceWorld * toleranceWorld
  for (const edge of edges) {
    const fromPos = positions[edge.from]
    const toPos = positions[edge.to]
    if (!fromPos || !toPos) {
      continue
    }
    const fromSize = sizes.get(edge.from) ?? { width: 200, height: 74 }
    const toSize = sizes.get(edge.to) ?? { width: 200, height: 74 }
    const ctrl = edgeControlPoint(fromPos, toPos, curveOffsets.get(edge.id) ?? 0)
    const start = clipLineToCardRect(
      fromPos.x,
      fromPos.y,
      fromSize.width,
      fromSize.height,
      ctrl.x,
      ctrl.y
    )
    const end = clipLineToCardRect(toPos.x, toPos.y, toSize.width, toSize.height, ctrl.x, ctrl.y)
    for (let s = 0; s < 10; s += 1) {
      const t0 = s / 10
      const t1 = (s + 1) / 10
      const p0 = quadPoint(start, ctrl, end, t0)
      const p1 = quadPoint(start, ctrl, end, t1)
      const dSq = pointToSegmentDistSq(wx, wy, p0.x, p0.y, p1.x, p1.y)
      if (dSq < bestDistSq) {
        bestDistSq = dSq
        best = edge
      }
    }
  }
  return best
}

function quadPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const mt = 1 - t
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y
  }
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) {
    return (px - x1) ** 2 + (py - y1) ** 2
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
  return (px - (x1 + t * dx)) ** 2 + (py - (y1 + t * dy)) ** 2
}
