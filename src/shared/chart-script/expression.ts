import { scalar } from './arguments'
import { fail, maxDepth, unsupported } from './diagnostic'
import { constant, requireType, type Cell, type Graph } from './graph'
import { decodeColor } from './inputs'
import { palette, prices, scriptFunctions } from './language'
import type { Call, Expr } from './parser'
import { binary, commonType, scalarCall, unary } from './scalar'
import { technical } from './technical'

export type Binding = { slot: Cell; mutable: boolean; output?: boolean; captured?: boolean }
export type Scope = Map<string, Binding>

export class Expressions {
  private depth = 0
  constructor(
    private readonly graph: Graph,
    private readonly invoke: (call: Call, args: Cell[]) => Cell[]
  ) {}

  one(scope: Scope, expr: Expr) {
    return scalar(expr, this.many(scope, expr))
  }

  many(scope: Scope, expr: Expr): Cell[] {
    this.graph.enter(expr.at)
    if (++this.depth > maxDepth) {
      fail(expr.at, 'LIMIT_EXCEEDED', 'Reduce nested expressions or function calls.')
    }
    const result = this.build(scope, expr)
    this.depth--
    return result
  }

  private build(scope: Scope, expr: Expr): Cell[] {
    const graph = this.graph
    const { at } = expr
    const read = (item: Expr) => this.one(scope, item)
    switch (expr.kind) {
      case 'name': {
        const { name } = expr
        if (name === 'na') {
          return [constant(Number.NaN, 'na')]
        }
        if (name === 'true' || name === 'false') {
          return [constant(Number(name === 'true'), 'bool')]
        }
        if (name === 'time' || name === 'bar_index' || prices.includes(name)) {
          return [graph.source(name)]
        }
        if (name === 'ta.tr') {
          return technical(graph, { kind: 'call', at, name, args: [] }, [])
        }
        const hex = name.startsWith('color.') ? palette.get(name.slice(6)) : undefined
        if (hex) {
          return [constant(decodeColor(hex), 'color')]
        }
        const binding = scope.get(name)
        if (!binding) {
          unsupported(at, `the name ${name}`)
        }
        if (binding.output) {
          fail(at, 'TYPE_ERROR', 'Use a plot reference only in fill().')
        }
        return [binding.slot]
      }
      case 'literal':
        if (at.kind === 'string') {
          return [graph.string(at.text)]
        }
        return [
          at.kind === 'color' ? constant(decodeColor(at.text), 'color') : constant(Number(at.text))
        ]
      case 'history':
        return [graph.history(at, read(expr.series), read(expr.offset))]
      case 'unary':
        return [unary(graph, at, at.text, read(expr.value))]
      case 'binary':
        return [binary(graph, at, at.text, read(expr.left), read(expr.right))]
      case 'choice': {
        const test = read(expr.test)
        const a = read(expr.yes)
        const b = read(expr.no)
        requireType(expr.test.at, test, 'bool')
        return [
          graph.derive(at, commonType(at, a, b), [test, a, b], () =>
            test.value ? a.value : b.value
          )
        ]
      }
      case 'list':
        if (!expr.items.length || expr.items.length > 16) {
          fail(expr.at, 'LIMIT_EXCEEDED', 'Use a tuple with 1 to 16 values.')
        }
        return expr.items.map(read)
      case 'call': {
        const { name } = expr
        const args = expr.args.map((arg) => read(arg.expr))
        if (!Object.hasOwn(scriptFunctions, name)) {
          return this.invoke(expr, args)
        }
        if (name.startsWith('ta.') || name === 'math.sum') {
          return technical(graph, expr, args)
        }
        return [scalarCall(graph, expr, args)]
      }
    }
  }
}
