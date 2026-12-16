import type { WorldNode } from '../../../../../shared/loupist/world-query'
import {
  drawInlinePill,
  roundedRectPath,
  truncateCanvasText,
  type WorldCanvasContext
} from './world-canvas-primitives'
import type { WorldCanvasDrawInput } from './world-canvas-renderer'
import { nodeOrbRadius, type computeWorldLod, type WorldCardSize } from './world-canvas-viewport'

export type LabelBounds = { x: number; y: number; w: number; h: number }

export function collides(rect: LabelBounds, placed: LabelBounds[]): boolean {
  return placed.some(
    (box) =>
      rect.x < box.x + box.w + 3 &&
      rect.x + rect.w + 3 > box.x &&
      rect.y < box.y + box.h + 3 &&
      rect.y + rect.h + 3 > box.y
  )
}

export function drawWorldNodeCard(
  ctx: WorldCanvasContext,
  node: WorldNode,
  pos: { x: number; y: number },
  size: WorldCardSize,
  input: WorldCanvasDrawInput,
  lod: ReturnType<typeof computeWorldLod>,
  dimmed: boolean,
  placed: LabelBounds[]
): void {
  const { theme, camera } = input
  const r = nodeOrbRadius(size)
  const selected = input.selectedItem?.kind === 'node' && input.selectedItem.id === node.id
  const hovered = input.hoveredItem?.kind === 'node' && input.hoveredItem.id === node.id
  const active = selected || hovered
  const contested = node.contestedCount > 0
  const isCluster = node.kind === 'supernode'
  const title = input.displayLabels.get(node.id) ?? node.label
  const role = input.roles.get(node.id) ?? 'subject'
  const color = theme.roles[role]
  const alpha = dimmed ? 0.23 : 1
  const hub = r >= 21

  ctx.save()
  ctx.translate(pos.x, pos.y)
  if (active || hub) {
    ctx.beginPath()
    ctx.arc(0, 0, r + (active ? 9 : 6), 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.globalAlpha = alpha * (active ? 0.19 : 0.09)
    ctx.fill()
  }
  if (active || contested || isCluster) {
    ctx.beginPath()
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2)
    ctx.strokeStyle = contested ? theme.warning : active ? theme.foreground : color
    ctx.lineWidth = (active ? 1.6 : 1.2) / camera.zoom
    ctx.globalAlpha = alpha
    if (isCluster || contested) {
      ctx.setLineDash([4, 4])
    }
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.globalAlpha = alpha
  ctx.fillStyle = theme.background
  ctx.fill()
  ctx.fillStyle = color
  ctx.globalAlpha = alpha * (active ? 0.35 : hub ? 0.26 : 0.16)
  ctx.fill()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = (active || hub ? 1.8 : 1.25) / camera.zoom
  ctx.stroke()
  if (isCluster) {
    ctx.font = `600 13px ${theme.fontMono}`
    ctx.fillStyle = theme.foreground
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(node.memberCount), 0, 0.5)
  } else if (role === 'figures') {
    const w = r / 5
    for (let i = 0; i < 3; i++) {
      const h = w * (i + 2)
      ctx.fillRect((i - 1) * w * 1.5 - w / 2, w * 2 - h, w, h)
    }
  } else if (role === 'connector') {
    const d = r * 0.48
    ctx.beginPath()
    ctx.moveTo(0, -d)
    ctx.lineTo(d, 0)
    ctx.lineTo(0, d)
    ctx.lineTo(-d, 0)
    ctx.closePath()
    ctx.fill()
  } else {
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2)
    if (role === 'counterpart') {
      ctx.stroke()
    } else {
      ctx.fill()
    }
  }
  if (contested) {
    drawInlinePill(
      ctx,
      r * 0.78,
      -r - 6,
      `!${node.contestedCount}`,
      theme.warningBg,
      theme.warningText,
      theme.warningBorder,
      theme.fontSans
    )
  }

  if (active || isCluster || contested || hub || lod.showCardMeta) {
    const scale = 1 / camera.zoom
    const labelWidth = Math.min(180, Math.max(96, 155 * camera.zoom))
    const strong = active || hub
    ctx.scale(scale, scale)
    ctx.font = `${strong ? 600 : 500} ${strong ? 14 : 13}px ${theme.fontSans}`
    const text = truncateCanvasText(ctx, title, labelWidth)
    const w = Math.ceil(ctx.measureText(text).width) + 12
    const h = 22
    const y = r * camera.zoom + 7
    const rect = { x: pos.x - (w * scale) / 2, y: pos.y + y * scale, w: w * scale, h: h * scale }
    if (active || !collides(rect, placed)) {
      placed.push(rect)
      roundedRectPath(ctx, -w / 2, y, w, h, 5)
      ctx.fillStyle = active ? theme.card : theme.labelBackdrop
      ctx.fill()
      if (active) {
        ctx.strokeStyle = color
        ctx.lineWidth = 1
        ctx.stroke()
      }
      ctx.fillStyle = theme.foreground
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, 0, y + h / 2 + 0.5)
    }
  }
  ctx.restore()
}
