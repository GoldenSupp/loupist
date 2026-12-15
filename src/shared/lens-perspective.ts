import terms from './loupist/percentage-terms.json'

export type Perspective = {
  measurement: string
  unit: string
  support: string
  counter?: string
  requires: string[]
  when: 'supported' | 'contradicted' | 'unmet'
}

export const decimalPattern = /^[+-]?\d+(?:\.\d+)?$/

export function exactDecimal(value: string) {
  return (
    value.length <= 130 && decimalPattern.test(value) && value.replace(/[+.-]/g, '').length <= 128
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

const enclosures = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
  ['【', '】'],
  ['「', '」'],
  ['『', '』'],
  ['〈', '〉'],
  ['《', '》']
])

function percentSign(value: string) {
  return value.length === 1 && value.normalize('NFKC') === '%'
}

function enclosedPercent(before: string, after: string, inTable: boolean) {
  const opening = before.at(-1)?.normalize('NFKC') ?? ''
  const closing = enclosures.get(opening)
  if (!closing || !after.slice(1).trimStart().normalize('NFKC').startsWith(closing)) {
    return false
  }
  // Parentheses around a whole accounting cell can encode a negative number.
  return (
    opening !== '(' || !inTable || before.slice(before.lastIndexOf('\n') + 1).trimStart().length > 1
  )
}

export function completeDecimal(source: string, start: number, end: number) {
  const columnStart = source.lastIndexOf('|', start - 1) + 1
  const left = source.slice(columnStart, start)
  const right = source.slice(end).split('|', 1)[0]
  const before = left.trimEnd()
  const after = right.trimStart()
  const percent = percentSign(after.charAt(0))
  // A separator may be a Unicode symbol, punctuation, or a run of spaces and marks.
  const continuation = /[\p{P}\p{S}\p{M}\s]*$/u.exec(before)?.[0] ?? ''
  const preceding = before.slice(0, before.length - continuation.length)
  return (
    start >= 0 &&
    start < end &&
    end <= source.length &&
    exactDecimal(source.slice(start, end)) &&
    (!left ||
      /[\s:：=]$/u.test(left) ||
      (percent && /[\p{Lo}\p{Ps}\p{Quotation_Mark}]$/u.test(left))) &&
    !/[\p{Pd}\p{Sc}＋﹢±*/⁄／]/u.test(continuation) &&
    (!/\p{Ps}/u.test(continuation) ||
      (percent && enclosedPercent(before, after, columnStart > 0 || source.includes('|', end)))) &&
    !/(?:^|\s)[.．٫]$/u.test(before) &&
    !/\p{Sm}/u.test(continuation.replaceAll('=', '')) &&
    !/\p{N}(?:\s*[EeＥｅ])?$/u.test(preceding) &&
    !/^[\p{N}\p{Pd}\p{Sm}＋﹢±.．٫]/u.test(after) &&
    !/^(?:[\p{P}\p{S}\p{M}\s]+|[EeＥｅ]\s*[+−-]?)\s*\p{N}/u.test(after)
  )
}

const pointUnits = terms.points.split(' ')
const compoundOperator = /^[\p{Sm}\p{M}\p{Cf}⁄/·×^%‰‱〜]/u
const joinedPoints = terms.joinedPoints.split(' ')
const unitSymbols = terms.symbols.split(' ')
const bounds = terms.bounds.split(' ')

function extendsPercent(text: string, attached: boolean) {
  return (
    joinedPoints.some((unit) => text.startsWith(unit)) ||
    unitSymbols.some(
      (unit) => text.startsWith(unit) && (attached || !/^\p{L}/u.test(text.slice(unit.length)))
    ) ||
    pointUnits.some(
      (word) => text.startsWith(word) && !/^\p{Cased_Letter}/u.test(text.slice(word.length))
    )
  )
}

function percentBoundary(rest: string) {
  // Keep the original selection literal. Fold width and case only for unit comparisons.
  const tail = rest.normalize('NFKC').toLowerCase()
  if (extendsPercent(tail, true) || bounds.some((word) => tail.startsWith(word))) {
    return false
  }

  const boundary = tail.replace(/^\p{Lo}+/u, '')
  if (!boundary || /^\p{Terminal_Punctuation}/u.test(boundary)) {
    return !/^[.,]\p{N}/u.test(boundary)
  }
  const next = boundary.replace(/^[\s\p{Pe}\p{Quotation_Mark}–—-]+/u, '')
  if (/^\p{Ps}/u.test(next)) {
    const note = next
      .slice(1)
      .split(/\p{Pe}/u, 1)[0]
      .trim()
    return (
      !compoundOperator.test(note) &&
      !note
        .split(/\s+/u)
        .every(
          (word) =>
            pointUnits.includes(word) ||
            unitSymbols.includes(word) ||
            joinedPoints.some((unit) => word.startsWith(unit))
        )
    )
  }
  return (
    next !== boundary &&
    !extendsPercent(next, false) &&
    !compoundOperator.test(next) &&
    !/^per\b/u.test(next) &&
    (!/^\p{N}/u.test(next) || (boundary !== tail && /^\s/u.test(boundary)))
  )
}

export function reviewedQuantity(source: string, start: number, end: number, unit: string) {
  if (!completeDecimal(source, start, end)) {
    return false
  }
  const suffix = source
    .slice(end)
    .split('|', 1)[0]
    .replace(/^[\p{Zs}\t]+/u, '')
  const rest = suffix.slice(unit.length)
  const percent = percentSign(unit)
  // The declared unit must be a whole literal next to the quantity, never inferred from a title.
  const matches = percent
    ? percentSign(suffix.charAt(0))
    : /^[\p{L}\p{Sc}°%‰‱℃℉][\p{L}\p{M}\p{Sc}°%‰‱²³]*(?:[ /·][\p{L}\p{Sc}°%‰‱][\p{L}\p{M}²³]*)*$/u.test(
        unit
      ) && suffix.startsWith(unit)
  return (
    matches &&
    !/^[\p{Zs}\t]*(?:[/⁄／·×^]|per\b)/iu.test(rest) &&
    !/^[\p{P}\p{S}\p{M}\p{Zs}\t]*\p{N}/u.test(rest) &&
    (percent ? percentBoundary(rest) : /^(?:$|\s|[.,;:!?。，、](?:\s|$))/u.test(rest))
  )
}
