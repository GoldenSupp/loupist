import { fail, unsupported } from './diagnostic'
import { numeric, requireType, type Cell, type Graph } from './graph'
import { validKey } from './lexer'
import type { Call, Expr } from './parser'

export type Read = (expr: Expr) => Cell
export class Arguments {
  readonly fields = new Map<string, Expr>()

  constructor(
    readonly call: Call,
    order: string[],
    extras: string[] = []
  ) {
    let named = false
    for (const [i, arg] of call.args.entries()) {
      if (arg.name) {
        named = true
      } else if (named) {
        fail(arg.expr.at, 'SYNTAX_ERROR', 'Place positional arguments before named arguments.')
      }
      const key = arg.name ?? order[i]
      if (!key || (!order.includes(key) && !extras.includes(key))) {
        unsupported(arg.expr.at, `${key ?? 'extra arguments'} in ${call.name}`)
      }
      if (this.fields.has(key)) {
        fail(arg.expr.at, 'SYNTAX_ERROR', `Provide ${key} only once.`)
      }
      this.fields.set(key, arg.expr)
    }
  }

  get(key: string): Expr {
    return (
      this.fields.get(key) ??
      fail(this.call.at, 'SYNTAX_ERROR', `Provide ${key} in ${this.call.name}.`)
    )
  }

  text(key: string, fallback?: string, max = 256) {
    if (!this.fields.has(key) && fallback !== undefined) {
      return fallback
    }
    const { kind, at } = this.get(key)
    if (kind !== 'literal' || at.kind !== 'string' || !at.text.trim() || at.text.length > max) {
      fail(at, 'TYPE_ERROR', `Use quoted text up to ${max} characters for ${key}.`)
    }
    return at.text
  }

  key(fallback: string) {
    const id = this.text('key', fallback, 64)
    if (!validKey(id)) {
      fail(
        this.fields.get('key')?.at ?? this.call.at,
        'INVALID_INPUT',
        'Use a key starting with a letter followed by letters, digits or _.'
      )
    }
    return id
  }

  choice<T extends string>(name: string, prefix: string, options: readonly T[], fallback: T) {
    const arg = this.fields.get(name)
    if (!arg) {
      return fallback
    }
    const value =
      arg.kind === 'name' && arg.name.startsWith(prefix)
        ? arg.name.slice(prefix.length)
        : arg.at.kind === 'string'
          ? arg.at.text
          : ''
    return (
      options.find((option) => option === value) ??
      fail(arg.at, 'INVALID_INPUT', `Choose ${options.join(', ')} for ${name}.`)
    )
  }

  number(key: string, read: Read, fallback: number, min: number, max: number, integer = false) {
    const expr = this.fields.get(key)
    if (!expr) {
      return fallback
    }
    const cell = read(expr)
    if (cell.mode !== 'literal') {
      fail(expr.at, 'TYPE_ERROR', `Use a constant for ${key}.`)
    }
    return numeric(expr.at, cell, min, max, integer)
  }

  bool(key: string, fallback: boolean) {
    const expr = this.fields.get(key)
    if (!expr) {
      return fallback
    }
    if (expr.kind !== 'name' || (expr.name !== 'true' && expr.name !== 'false')) {
      fail(expr.at, 'TYPE_ERROR', `Use true or false for ${key}.`)
    }
    return expr.name === 'true'
  }
}

export function positional(call: Call, min: number, max = min) {
  if (call.args.some((arg) => arg.name)) {
    unsupported(call.at, `named arguments in ${call.name}`)
  }
  if (call.args.length < min || call.args.length > max) {
    const count = min === max ? String(min) : `${min} to ${max}`
    fail(call.at, 'TYPE_ERROR', `${call.name} expects ${count} argument(s).`)
  }
}

export function header(graph: Graph, call: Call, read: Read) {
  const second = call.args[1]
  const short =
    call.name === 'study' &&
    !second?.name &&
    second?.expr.kind === 'name' &&
    ['true', 'false'].includes(second.expr.name)
  const opts = new Arguments(
    call,
    short ? ['title', 'overlay'] : ['title', 'shorttitle', 'overlay', 'precision'],
    ['pane', 'version']
  )
  const manifest = graph.manifest
  manifest.name = opts.text('title')
  if (opts.fields.has('version')) {
    opts.number('version', read, 1, 1, 1, true)
  }
  if (opts.fields.has('shorttitle')) {
    manifest.shortTitle = opts.text('shorttitle')
  }
  if (opts.fields.has('precision')) {
    manifest.precision = opts.number('precision', read, 0, 0, 12, true)
  }
  if (opts.fields.has('pane') && opts.fields.has('overlay')) {
    fail(call.at, 'INVALID_INPUT', 'Choose either pane or overlay.')
  }
  const pane = opts.choice('pane', 'pane.', ['overlay', 'separate'], 'separate')
  manifest.overlay = opts.bool('overlay', pane === 'overlay')
}

export function scalar(expr: Expr, cells: Cell[]) {
  if (cells.length !== 1) {
    fail(expr.at, 'TYPE_ERROR', `Assign the ${cells.length} values to a list of names.`)
  }
  return cells[0]
}

export function boolean(expr: Expr, read: Read) {
  const cell = read(expr)
  requireType(expr.at, cell, 'bool')
  return cell
}
