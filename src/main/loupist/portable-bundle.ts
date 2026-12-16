import { requireThat } from './contract'

export function portableText(s: string) {
  return (
    s.isWellFormed() &&
    !/(?:loupist:\S{0,256}?[a-f\d]{64}|file:\/\/|(?:^|[\s("'=])(?:\/[^/\s]+\/|[a-z]:[\\/]|\\\\|~\/)|https?:\/\/[^\s]*[?@]|(?:authorization|bearer|api[_-]?key|access[_-]?token|password)\s*[:= ]\s*\S+)/i.test(
      s
    )
  )
}

export function parseBundleJson(text: string): unknown {
  requireThat(Buffer.byteLength(text) <= 8 * 1024 * 1024, 'frame_too_large')
  const widths: number[] = []
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '\\') {
      i++
    } else if (c === '"') {
      quoted = !quoted
    } else if (!quoted) {
      if (c === '{' || c === '[') {
        requireThat(widths.push(1) <= 12, 'invalid_bundle')
      } else if (c === ']' || c === '}') {
        widths.pop()
      } else if (c === ',') {
        const maxWidth = widths.length <= 3 ? 10000 : 256
        requireThat(++widths[widths.length - 1] <= maxWidth, 'too_many_records')
      }
    }
  }
  return JSON.parse(text)
}
