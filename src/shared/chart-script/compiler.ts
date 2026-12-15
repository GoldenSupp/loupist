import type { StudyValue } from '../chart-compute/model'
import { boolean, header, positional } from './arguments'
import { fail, start, unsupported } from './diagnostic'
import { Expressions, type Scope } from './expression'
import { Graph, requireType, run, spend, type Cell, type ValueType } from './graph'
import { input } from './inputs'
import { scriptConstants, scriptFunctions } from './language'
import type { Token } from './lexer'
import { Outputs } from './outputs'
import { parse, type Call, type Expr, type Statement } from './parser'

type Block = { scope: Scope; guard?: Cell; top?: boolean }
type Definition = Extract<Statement, { kind: 'def' }> & { scope: Scope }
type SetStatement = Extract<Statement, { kind: 'set' }>

function declaredType(at: Token, type: string | undefined, value: Cell): ValueType {
  if (!type) {
    return value.type
  }
  if (type === 'int' || type === 'float') {
    requireType(at, value, 'number')
    return 'number'
  }
  if (type === 'bool' || type === 'string' || type === 'color') {
    requireType(at, value, type)
    return type
  }
  return unsupported(at, type)
}

function unique(scope: Scope | Set<string>, name: Token) {
  const captured = scope instanceof Map && scope.get(name.text)?.captured
  if ((scope.has(name.text) && !captured) || scriptConstants.includes(name.text)) {
    fail(name, 'TYPE_ERROR', `${name.text} already exists. Use := to update a variable.`)
  }
}

function mutableDeclarations(code: Statement[]) {
  const mutable = new Set<Token>()
  function collect(list: Statement[], parent?: Map<string, Token>) {
    const scope = new Map(parent)
    for (const node of list) {
      if (node.kind === 'set') {
        if (node.update) {
          const target = scope.get(node.names[0].text)
          if (target) {
            mutable.add(target)
          }
        } else {
          for (const name of node.names) {
            scope.set(name.text, name)
          }
        }
      } else if (node.kind === 'if') {
        collect(node.yes, scope)
        collect(node.no, scope)
      } else if ('body' in node) {
        collect(node.body, node.kind === 'def' ? undefined : scope)
      }
    }
  }
  collect(code)
  return mutable
}

export function build(source: string, params: Record<string, StudyValue>): Graph {
  const graph = new Graph(params)
  const outputs = new Outputs()
  const expressions = new Expressions(graph, invoke)
  const functions = new Map<string, Definition>()
  const active = new Set<string>()
  const code = parse(source)
  const mutable = mutableDeclarations(code)

  function invoke(call: Call, args: Cell[]): Cell[] {
    const fn = functions.get(call.name)
    if (!fn) {
      unsupported(call.at, call.name)
    }
    if (active.has(call.name)) {
      unsupported(call.at, 'recursive calls')
    }
    active.add(call.name)
    positional(call, fn.params.length)
    const scope = new Map(fn.scope)
    for (const [i, name] of fn.params.entries()) {
      scope.set(name.text, { slot: args[i], mutable: false })
    }
    const tail = fn.body.at(-1)
    if (tail?.kind !== 'expr') {
      fail(fn.at, 'TYPE_ERROR', 'End the function with its return expression.')
    }
    statements(fn.body.slice(0, -1), { scope })
    const result = expressions.many(scope, tail.value)
    active.delete(call.name)
    return result
  }

  function assign(node: SetStatement, block: Block) {
    const { scope, guard, top } = block
    const { names, value, at, update, persistent, type } = node
    const read = (expr: Expr) => expressions.one(scope, expr)
    let cells: Cell[]
    if (value.kind === 'call' && (value.name.startsWith('input.') || outputs.has(value.name))) {
      if (!top || names.length !== 1 || update || persistent) {
        unsupported(at, 'local or mutable input and output declarations')
      }
      const name = names[0]
      unique(scope, name)
      if (outputs.has(value.name)) {
        outputs.add(graph, value, read, name.text)
        scope.set(name.text, { slot: graph.series('na'), mutable: false, output: true })
        return
      }
      cells = [input(graph, value, name.text, read)]
      if (mutable.has(name)) {
        fail(at, 'TYPE_ERROR', 'Copy an input to a variable before changing it.')
      }
    } else {
      cells = expressions.many(scope, value)
    }
    if (names.length !== cells.length) {
      fail(at, 'TYPE_ERROR', `Use ${cells.length} names to assign this expression.`)
    }
    for (const [i, name] of names.entries()) {
      if (name.text === '_' && !update) {
        continue
      }
      const cell = cells[i]
      if (update) {
        const target = scope.get(name.text)
        if (!target?.mutable) {
          fail(name, 'TYPE_ERROR', `Declare ${name.text} with = before using :=.`)
        }
        const slot = target.slot
        requireType(at, cell, slot.type)
        graph.emit(at, () => {
          if (!guard || guard.value) {
            slot.value = cell.value
          }
        })
      } else {
        unique(scope, name)
        const changing = mutable.has(name)
        const kind = declaredType(at, type, cell)
        if (changing && kind === 'na') {
          fail(
            name,
            'TYPE_ERROR',
            'Declare a type such as float, bool, color or string before assigning na.'
          )
        }
        const slot = graph.declare(at, cell, persistent, changing, kind, guard)
        scope.set(name.text, { slot, mutable: changing })
      }
    }
  }

  function statements(list: Statement[], block: Block) {
    const { scope, guard, top } = block
    const read = (expr: Expr) => expressions.one(scope, expr)
    for (const node of list) {
      const { at } = node
      graph.enter(at)
      switch (node.kind) {
        case 'expr': {
          const expr = node.value
          if (!top || expr.kind !== 'call' || !outputs.has(expr.name)) {
            if (expr.kind === 'call' && !Object.hasOwn(scriptFunctions, expr.name)) {
              unsupported(expr.at, expr.name)
            }
            fail(at, 'TYPE_ERROR', 'Assign a value or use a top-level output.')
          }
          outputs.add(graph, expr, read)
          break
        }
        case 'def': {
          if (!top) {
            unsupported(at, 'nested function declarations')
          }
          unique(scope, at)
          if (functions.has(at.text) || Object.hasOwn(scriptFunctions, at.text)) {
            fail(at, 'TYPE_ERROR', 'Choose a unique function name.')
          }
          if (functions.size >= 32) {
            fail(at, 'LIMIT_EXCEEDED', 'Use at most 32 functions.')
          }
          const captured: Scope = new Map()
          for (const [key, value] of scope) {
            captured.set(key, { ...value, mutable: false, captured: true })
          }
          const seen = new Set<string>()
          for (const name of node.params) {
            unique(seen, name)
            seen.add(name.text)
          }
          functions.set(at.text, { ...node, scope: captured })
          break
        }
        case 'set':
          assign(node, block)
          break
        case 'if': {
          const test = boolean(node.test, read)
          const yes = graph.series('bool')
          const no = graph.series('bool')
          graph.emit(at, () => {
            const enabled = !guard || !!guard.value
            yes.value = Number(enabled && !!test.value)
            no.value = Number(enabled && !test.value)
          })
          statements(node.yes, { scope: new Map(scope), guard: yes })
          statements(node.no, { scope: new Map(scope), guard: no })
          break
        }
        case 'while': {
          let test: Cell
          const condition = graph.nested(() => {
            test = boolean(node.test, read)
          })
          const body = graph.nested(() => statements(node.body, { scope: new Map(scope) }))
          graph.emit(at, (frame) => {
            if (guard && !guard.value) {
              return
            }
            while (true) {
              spend(frame, at)
              run(condition, frame)
              if (!test.value) {
                break
              }
              run(body, frame)
            }
          })
          break
        }
        case 'for': {
          unique(scope, node.index)
          const from = read(node.from)
          const to = read(node.to)
          const step = node.step ? read(node.step) : undefined
          for (const cell of [from, to, ...(step ? [step] : [])]) {
            requireType(at, cell, 'number')
          }
          const slot = graph.series()
          slot.local = true
          const local = new Map(scope)
          local.set(node.index.text, { slot, mutable: false })
          const body = graph.nested(() => statements(node.body, { scope: local }))
          graph.emit(at, (frame) => {
            if (guard && !guard.value) {
              return
            }
            const begin = from.value
            const end = to.value
            const increment = step?.value ?? 1
            if (
              !Number.isSafeInteger(begin) ||
              !Number.isSafeInteger(end) ||
              !Number.isSafeInteger(increment) ||
              increment <= 0
            ) {
              fail(at, 'INVALID_INPUT', 'Use integer loop bounds and a positive integer step.')
            }
            const up = end >= begin
            const delta = up ? increment : -increment
            for (let i = begin; up ? i <= end : i >= end; i += delta) {
              spend(frame, at)
              slot.value = i
              run(body, frame)
            }
          })
          break
        }
      }
    }
  }

  const first = code[0]
  if (
    first?.kind !== 'expr' ||
    first.value.kind !== 'call' ||
    !['indicator', 'study'].includes(first.value.name)
  ) {
    fail(first?.at ?? start, 'SYNTAX_ERROR', 'Start with indicator("Name") or study("Name").')
  }
  const scope: Scope = new Map()
  header(graph, first.value, (expr) => expressions.one(scope, expr))
  statements(code.slice(1), { scope, top: true })
  const { inputs, plots } = graph.manifest
  if (!plots.length) {
    fail(first.at, 'TYPE_ERROR', 'Add a plot, visual output or signal.')
  }
  if (plots.every((plot) => plot.kind === 'signal' || plot.kind === 'bar')) {
    graph.manifest.overlay = true
  }
  if (Object.keys(params).some((key) => !inputs.some((def) => def.key === key))) {
    fail(first.at, 'INVALID_INPUT', 'Remove unknown input keys.')
  }
  return graph
}
