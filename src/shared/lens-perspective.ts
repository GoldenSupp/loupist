export type Perspective = {
  measurement: string
  unit: string
  support: string
  counter?: string
  requires: string[]
  when: 'supported' | 'contradicted' | 'unmet'
}

export function exactDecimal(value: string) {
  return (
    value.length <= 130 &&
    /^-?\d+(?:\.\d+)?$/.test(value) &&
    value.replace(/[-.]/g, '').length <= 128
  )
}

export function parseComparison(text: string) {
  const decimal = text.slice(1)
  if (!exactDecimal(decimal)) {
    return undefined
  }
  switch (text[0]) {
    case '=':
      return { op: 'equals' as const, value: decimal }
    case '>':
      return { op: 'above' as const, decimal }
    case '<':
      return { op: 'below' as const, decimal }
    default:
      return undefined
  }
}

export type DecimalProvenance = {
  origin: 'user-entered'
  unitBasis: 'user-declared-literal'
  measurement: string
  unit: string
}

export function completeDecimal(source: string, start: number, end: number) {
  const left = source.slice(0, start)
  const right = source.slice(end)
  const before = left.trimEnd()
  const after = right.trimStart()
  // A separator may be a Unicode symbol, punctuation, or a run of spaces and marks.
  const continuation = /[\p{P}\p{S}\p{M}\s]*$/u.exec(before)?.[0] ?? ''
  const preceding = before.slice(0, before.length - continuation.length)
  return (
    start >= 0 &&
    start < end &&
    end <= source.length &&
    exactDecimal(source.slice(start, end)) &&
    (!left || /[\s:：=]$/u.test(left)) &&
    !/[\p{Pd}\p{Sc}＋﹢±(（]/u.test(continuation) &&
    !/(?:^|\s)[.．٫]$/u.test(before) &&
    !/\p{Sm}/u.test(continuation.replaceAll('=', '')) &&
    !/\p{N}(?:\s*[EeＥｅ])?$/u.test(preceding) &&
    !/^[\p{N}\p{Pd}\p{Sm}＋﹢±.．٫]/u.test(after) &&
    !/^(?:[\p{P}\p{S}\p{M}\s]+|[EeＥｅ]\s*[+−-]?)\s*\p{N}/u.test(after)
  )
}

export function reviewedQuantity(source: string, start: number, end: number, unit: string) {
  if (!completeDecimal(source, start, end)) {
    return false
  }
  const suffix = source.slice(end).replace(/^[\p{Zs}\t]+/u, '')
  const rest = suffix.slice(unit.length)
  // The declared unit must be a whole literal next to the quantity, never inferred from a title.
  return (
    /^[\p{L}\p{Sc}°%‰‱℃℉][\p{L}\p{M}\p{Sc}°%‰‱²³]*(?:[ /·][\p{L}\p{Sc}°%‰‱][\p{L}\p{M}²³]*)*$/u.test(
      unit
    ) &&
    suffix.startsWith(unit) &&
    !/^[\p{Zs}\t]*(?:[/⁄／·×^]|per\b)/iu.test(rest) &&
    !/^[\p{P}\p{S}\p{M}\p{Zs}\t]*\p{N}/u.test(rest) &&
    (/^(?:$|\s|[.,;:!?。，、](?:\s|$))/u.test(rest) ||
      (unit === '%' &&
        /^(?:이다|다|입니다|였다|이었다|였습니다|이었습니다)(?:$|[.。](?:\s|$))/u.test(rest)))
  )
}
