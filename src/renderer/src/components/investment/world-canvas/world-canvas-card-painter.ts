import type { WorldNode } from '../../../../../shared/loupist/world-query'
import {
  classifyOriginTaint,
  formatCompactAuthority,
  highestAuthorityRank
} from './world-authority'
import {
  drawInlinePill,
  roundedRectPath,
  truncateCanvasText,
  wrapCanvasText,
  type WorldCanvasContext
} from './world-canvas-primitives'
import type { WorldCanvasDrawInput } from './world-canvas-renderer'
import type { computeWorldLod, WorldCardSize } from './world-canvas-viewport'

/** Draws a single entity or supernode card onto the 2D canvas without accent bars. */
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
  const left = pos.x - size.width / 2
  const top = pos.y - size.height / 2
  const radius = node.kind === 'supernode' ? 12 : 10
  const selected = input.selectedItem?.kind === 'node' && input.selectedItem.id === node.id
  const hovered = input.hoveredItem?.kind === 'node' && input.hoveredItem.id === node.id
  const contested = node.contestedCount > 0
  const title = input.displayLabels.get(node.id) ?? node.label

  ctx.save()
  ctx.globalAlpha = dimmed ? 0.42 : 1
  if (node.kind === 'supernode') {
    roundedRectPath(ctx, left + 4, top + 4, size.width, size.height, radius)
    ctx.fillStyle = theme.muted
    ctx.fill()
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 1
    ctx.stroke()
  }
  roundedRectPath(ctx, left, top, size.width, size.height, radius)
  ctx.fillStyle = hovered ? theme.cardHover : theme.card
  ctx.fill()
  ctx.strokeStyle = selected
    ? theme.ring
    : contested
      ? theme.warningBorder
      : hovered
        ? theme.borderStrong
        : theme.border
  ctx.lineWidth = selected ? 2 : 1
  ctx.stroke()
  if (selected) {
    roundedRectPath(ctx, left - 2, top - 2, size.width + 4, size.height + 4, radius + 2)
    ctx.strokeStyle = theme.ring
    ctx.globalAlpha = dimmed ? 0.2 : 0.38
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.globalAlpha = dimmed ? 0.42 : 1
  }

  const padX = 12
  const innerW = size.width - padX * 2
  const topY = top + 11
  if (input.camera.zoom < 0.85) {
    // Keep labels legible in screen pixels when several communities share a viewport.
    const zoom = input.camera.zoom
    ctx.translate(left, top)
    ctx.scale(1 / zoom, 1 / zoom)
    ctx.font = `600 12px ${theme.fontSans}`
    ctx.fillStyle = theme.foreground
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const label = node.kind === 'supernode' ? `${title} · ${node.memberCount}` : title
    ctx.fillText(
      truncateCanvasText(ctx, label, size.width * zoom - 16),
      8,
      (size.height * zoom) / 2
    )
    ctx.restore()
    return
  }
  if (node.kind === 'supernode') {
    drawSupernodeCardBody(ctx, node, title, left + padX, topY, innerW, contested, lod, input)
  } else {
    drawEntityCardBody(
      ctx,
      node,
      title,
      left + padX,
      left + size.width - padX,
      topY,
      innerW,
      contested,
      input
    )
  }
  if (lod.showCardMeta) {
    drawCardFooter(ctx, node, left + padX, top + size.height - 23, size.width, padX, input)
  }
  ctx.restore()
}

function drawSupernodeCardBody(
  ctx: WorldCanvasContext,
  node: Extract<WorldNode, { kind: 'supernode' }>,
  title: string,
  textX: number,
  topY: number,
  innerW: number,
  contested: boolean,
  lod: ReturnType<typeof computeWorldLod>,
  input: WorldCanvasDrawInput
): void {
  const { theme, t } = input
  const clusterText = t('investment.worldCanvas.clusterCount', '{{count}} entities', {
    count: node.memberCount
  })
  const pw = drawInlinePill(
    ctx,
    textX,
    topY,
    clusterText,
    theme.muted,
    theme.mutedForeground,
    theme.border,
    theme.fontSans
  )
  if (contested) {
    drawInlinePill(
      ctx,
      textX + pw + 6,
      topY,
      `! ${node.contestedCount}`,
      theme.warningBg,
      theme.warningText,
      theme.warningBorder,
      theme.fontSans
    )
  }
  ctx.font = `600 13px ${theme.fontSans}`
  ctx.fillStyle = theme.foreground
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(truncateCanvasText(ctx, title, innerW), textX, topY + 22)
  if (lod.showSubLabels) {
    const preview = node.topLabels.slice(1).join(' · ')
    if (preview) {
      ctx.font = `400 11px ${theme.fontSans}`
      ctx.fillStyle = theme.mutedForeground
      ctx.fillText(truncateCanvasText(ctx, preview, innerW), textX, topY + 40)
    }
  }
}

function drawEntityCardBody(
  ctx: WorldCanvasContext,
  node: Extract<WorldNode, { kind: 'entity' }>,
  title: string,
  textX: number,
  rightEdgeX: number,
  topY: number,
  innerW: number,
  contested: boolean,
  input: WorldCanvasDrawInput
): void {
  const { theme } = input
  const titleW = Math.max(80, innerW - (contested ? 38 : 0))
  ctx.font = `500 12.5px ${theme.fontSans}`
  ctx.fillStyle = theme.foreground
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  wrapCanvasText(ctx, title, titleW, 2).forEach((line, i) => {
    ctx.fillText(line, textX, topY + i * 16)
  })
  if (contested) {
    const badgeText = `! ${node.contestedCount}`
    ctx.font = `600 10px ${theme.fontSans}`
    const bw = Math.min(44, ctx.measureText(badgeText).width + 10)
    drawInlinePill(
      ctx,
      rightEdgeX - bw,
      topY,
      badgeText,
      theme.warningBg,
      theme.warningText,
      theme.warningBorder,
      theme.fontSans
    )
  }
}

function drawCardFooter(
  ctx: WorldCanvasContext,
  node: WorldNode,
  textX: number,
  footerY: number,
  cardWidth: number,
  padX: number,
  input: WorldCanvasDrawInput
): void {
  const { theme, t } = input
  if ('lensBadge' in node && typeof node.lensBadge === 'string') {
    const width = drawInlinePill(
      ctx,
      textX,
      footerY,
      node.lensBadge,
      theme.muted,
      theme.foreground,
      theme.border,
      theme.fontSans
    )
    if ('editBadge' in node && typeof node.editBadge === 'string') {
      drawInlinePill(
        ctx,
        textX + width + 5,
        footerY,
        node.editBadge,
        theme.muted,
        theme.mutedForeground,
        theme.border,
        theme.fontSans
      )
    }
    return
  }
  const rank = highestAuthorityRank(node.authorityRanks)
  const taint = classifyOriginTaint(node.originTaintJson)
  const authW = drawInlinePill(
    ctx,
    textX,
    footerY,
    formatCompactAuthority(rank, t),
    rank >= 50 ? theme.successBg : theme.muted,
    rank >= 50 ? theme.success : theme.mutedForeground,
    rank >= 50 ? theme.successBorder : theme.border,
    theme.fontSans
  )
  const rightEdgeX = textX - padX + cardWidth - padX
  if (taint.hasCustomConnector && textX + authW + 52 < textX - padX + cardWidth - 42) {
    drawInlinePill(
      ctx,
      textX + authW + 5,
      footerY,
      t('investment.worldCanvas.connectorTagShort', 'MCP'),
      theme.muted,
      theme.mutedForeground,
      theme.border,
      theme.fontSans
    )
  }
  ctx.font = `500 10.5px ${theme.fontSans}`
  ctx.fillStyle = theme.mutedForeground
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  const rightText =
    node.kind === 'supernode'
      ? t('investment.worldCanvas.drillCue', 'Explore ›')
      : t('investment.worldCanvas.factsCountShort', '{{count}} facts', {
          count: node.evidenceCount
        })
  ctx.fillText(rightText, rightEdgeX, footerY + 8)
}
