export type WorldCanvasContext = CanvasRenderingContext2D

export function roundedRectPath(
  ctx: WorldCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

export function drawInlinePill(
  ctx: WorldCanvasContext,
  x: number,
  y: number,
  label: string,
  fill: string,
  textFill: string,
  stroke: string,
  fontFamily: string
): number {
  ctx.font = `500 10px ${fontFamily}`
  const width = Math.ceil(ctx.measureText(label).width) + 10
  const height = 16
  roundedRectPath(ctx, x, y, width, height, 8)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = stroke
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = textFill
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x + width / 2, y + height / 2 + 0.5)
  return width
}

export function truncateCanvasText(
  ctx: WorldCanvasContext,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text
  }
  const chars = Array.from(text)
  let low = 0
  let high = chars.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (ctx.measureText(`${chars.slice(0, mid).join('')}…`).width <= maxWidth) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  return `${chars.slice(0, Math.max(1, low)).join('')}…`
}
