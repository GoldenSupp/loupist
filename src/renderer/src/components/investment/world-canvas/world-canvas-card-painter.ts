import type { WorldNode } from '../../../../../shared/loupist/world-query'
import {
  drawInlinePill,
  roundedRectPath,
  truncateCanvasText,
  type WorldCanvasContext
} from './world-canvas-primitives'
import type { WorldCanvasDrawInput } from './world-canvas-renderer'
import { nodeOrbRadius, type computeWorldLod, type WorldCardSize } from './world-canvas-viewport'

/** Draws an interactive circular entity orb or ringed Supernode cluster orb with floating CJK label. */
export function drawWorldNodeCard(
  ctx: WorldCanvasContext,
  node: WorldNode,
  pos: { x: number; y: number },
  size: WorldCardSize,
  input: WorldCanvasDrawInput,
  lod: ReturnType<typeof computeWorldLod>,
  dimmed: boolean
): void {
  const { theme } = input
  const r = nodeOrbRadius(size)
  const selected = input.selectedItem?.kind === 'node' && input.selectedItem.id === node.id
  const hovered = input.hoveredItem?.kind === 'node' && input.hoveredItem.id === node.id
  const contested = node.contestedCount > 0
  const isSupernode = node.kind === 'supernode'
  const title = input.displayLabels.get(node.id) ?? node.label

  ctx.save()
  ctx.globalAlpha = dimmed ? 0.24 : 1

  if (selected || hovered) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(pos.x, pos.y, r + 7, 0, Math.PI * 2)
    ctx.fillStyle = theme.ring
    ctx.globalAlpha = dimmed ? 0.1 : selected ? 0.26 : 0.16
    ctx.fill()
    ctx.restore()
  }

  if (contested) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(pos.x, pos.y, r + 5, 0, Math.PI * 2)
    ctx.fillStyle = theme.warning
    ctx.globalAlpha = dimmed ? 0.1 : 0.2
    ctx.fill()
    ctx.restore()
  }

  if (isSupernode) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(pos.x, pos.y, r + 6, 0, Math.PI * 2)
    ctx.strokeStyle = selected ? theme.ring : contested ? theme.warning : theme.borderStrong
    ctx.lineWidth = selected ? 1.8 : 1.2
    ctx.setLineDash([4, 4])
    ctx.stroke()
    ctx.restore()
  }

  ctx.beginPath()
  ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2)
  ctx.fillStyle = isSupernode
    ? theme.orbSupernodeFill
    : r >= 20 || node.evidenceCount >= 4
      ? theme.orbHubFill
      : theme.orbFill
  ctx.fill()
  ctx.strokeStyle = selected
    ? theme.ring
    : contested
      ? theme.warning
      : hovered
        ? theme.foreground
        : theme.orbRing
  ctx.lineWidth = selected ? 2.2 : hovered || contested ? 1.8 : 1.35
  ctx.stroke()

  if (isSupernode) {
    ctx.font = `600 ${r >= 36 ? 13 : 12}px ${theme.fontMono}`
    ctx.fillStyle = theme.foreground
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(node.memberCount), pos.x, pos.y + 0.5)
  } else {
    ctx.beginPath()
    ctx.arc(pos.x, pos.y, Math.max(3, Math.round(r * 0.26)), 0, Math.PI * 2)
    ctx.fillStyle = contested
      ? theme.warning
      : selected || hovered
        ? theme.foreground
        : theme.mutedForeground
    ctx.fill()
  }

  if (contested) {
    drawInlinePill(
      ctx,
      pos.x + r * 0.78,
      pos.y - r - 6,
      `!${node.contestedCount}`,
      theme.warningBg,
      theme.warningText,
      theme.warningBorder,
      theme.fontSans
    )
  }

  const showLabel = selected || hovered || isSupernode || contested || r >= 20 || lod.showCardMeta
  if (showLabel) {
    drawFloatingOrbLabel(ctx, pos, r, title, selected, hovered, node, lod, input)
  }

  ctx.restore()
}

function drawFloatingOrbLabel(
  ctx: WorldCanvasContext,
  pos: { x: number; y: number },
  r: number,
  title: string,
  selected: boolean,
  hovered: boolean,
  node: WorldNode,
  lod: ReturnType<typeof computeWorldLod>,
  input: WorldCanvasDrawInput
): void {
  const { theme } = input
  const fontWeight = selected || hovered || node.kind === 'supernode' || r >= 20 ? '600' : '500'
  const labelScale =
    input.camera.zoom < 0.78 ? Math.min(1.45, 0.78 / Math.max(0.35, input.camera.zoom)) : 1
  const fontPx = Number((11.5 * labelScale).toFixed(1))
  ctx.font = `${fontWeight} ${fontPx}px ${theme.fontSans}`
  const maxTextW = 152 * labelScale
  const text = truncateCanvasText(ctx, title, maxTextW)
  const textW = Math.ceil(ctx.measureText(text).width)
  const pillW = Math.max(36, textW + 14 * labelScale)
  const pillH = Math.round(20 * labelScale)
  const pillX = pos.x - pillW / 2
  const pillY = pos.y + r + 6

  roundedRectPath(ctx, pillX, pillY, pillW, pillH, 6)
  ctx.fillStyle = theme.labelBackdrop
  ctx.fill()
  if (selected || hovered) {
    ctx.strokeStyle = selected ? theme.ring : theme.borderStrong
    ctx.lineWidth = 1
    ctx.stroke()
  }

  ctx.fillStyle = theme.foreground
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, pos.x, pillY + pillH / 2 + 0.5)

  if (
    'lensBadge' in node &&
    typeof node.lensBadge === 'string' &&
    (selected || hovered || lod.showSubLabels)
  ) {
    const bw = Math.ceil(ctx.measureText(node.lensBadge).width) + 12
    drawInlinePill(
      ctx,
      pos.x - bw / 2,
      pillY + pillH + 4,
      node.lensBadge,
      theme.muted,
      theme.mutedForeground,
      theme.border,
      theme.fontSans
    )
  }
}
