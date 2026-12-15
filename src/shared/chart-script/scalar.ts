import { positional } from './arguments'
import { unsupported, type Position } from './diagnostic'
import { constant, numeric, requireType, type Cell, type Graph, type ValueType } from './graph'
import type { Call } from './parser'
import { naturalLog, exponential, power } from './transcendental'

const arithmetic = new Map<string, (a: number, b: number) => number>([
  ['+', (a, b) => a + b],
  ['-', (a, b) => a - b],
  ['*', (a, b) => a * b],
  ['/', (a, b) => a / b],
  ['%', (a, b) => a % b]
])
const comparison = new Map<string, (a: number, b: number) => boolean>([
  ['>', (a, b) => a > b],
  ['>=', (a, b) => a >= b],
  ['<', (a, b) => a < b],
  ['<=', (a, b) => a <= b],
  ['==', (a, b) => a === b],
  ['!=', (a, b) => a !== b]
])

export function commonType(at: Position, a: Cell, b: Cell): ValueType {
  if (a.type === 'na') {
    return b.type
  }
  requireType(at, b, a.type)
  return a.type
}

export function binary(graph: Graph, at: Position, op: string, a: Cell, b: Cell) {
  if (op === 'and' || op === 'or') {
    requireType(at, a, 'bool')
    requireType(at, b, 'bool')
    return graph.derive(at, 'bool', [a, b], () =>
      Number(op === 'and' ? !!a.value && !!b.value : !!a.value || !!b.value)
    )
  }
  if (op === '==' || op === '!=') {
    commonType(at, a, b)
  } else {
    requireType(at, a, 'number')
    requireType(at, b, 'number')
  }
  const test = comparison.get(op)
  if (test) {
    return graph.derive(at, 'bool', [a, b], () =>
      Number(Number.isFinite(a.value) && Number.isFinite(b.value) && test(a.value, b.value))
    )
  }
  const fn = arithmetic.get(op)
  if (!fn) {
    unsupported(at, op)
  }
  return graph.derive(at, 'number', [a, b], () => fn(a.value, b.value))
}

export function unary(graph: Graph, at: Position, op: string, a: Cell) {
  if (op === 'not') {
    requireType(at, a, 'bool')
    return graph.derive(at, 'bool', [a], () => Number(!a.value))
  }
  requireType(at, a, 'number')
  return op === '-' ? graph.derive(at, 'number', [a], () => -a.value) : a
}

const math = new Map<string, (x: number) => number>([
  ['math.abs', Math.abs],
  ['math.sqrt', Math.sqrt],
  ['math.log', naturalLog],
  ['math.log10', (x) => naturalLog(x) / Math.LN10],
  ['math.exp', exponential],
  ['math.floor', Math.floor],
  ['math.ceil', Math.ceil],
  ['math.sign', Math.sign]
])

function mathCall(graph: Graph, call: Call, args: Cell[]) {
  const { at, name } = call
  for (const [i, arg] of args.entries()) {
    requireType(call.args[i].expr.at, arg, 'number')
  }
  const derive = (fn: () => number, cost = args.length) =>
    graph.derive(at, 'number', args, fn, cost)
  const [a, b] = args
  const unary = math.get(name)
  if (unary) {
    positional(call, 1)
    return derive(() => unary(a.value), name.startsWith('math.log') || name === 'math.exp' ? 12 : 1)
  }
  switch (name) {
    case 'math.pow':
      positional(call, 2)
      return derive(() => power(a.value, b.value), 24)
    case 'math.round': {
      positional(call, 1, 2)
      const precision = b ? numeric(call.args[1].expr.at, b, -12, 12, true) : 0
      const scale = power(10, Math.abs(precision))
      return derive(() =>
        precision >= 0 ? Math.round(a.value * scale) / scale : Math.round(a.value / scale) * scale
      )
    }
    case 'math.min':
    case 'math.max':
    case 'math.avg': {
      positional(call, 2, 32)
      const fn = name === 'math.min' ? Math.min : name === 'math.max' ? Math.max : undefined
      return derive(() => {
        let result = a.value
        for (let i = 1; i < args.length; i++) {
          result = fn ? fn(result, args[i].value) : result + args[i].value
        }
        return fn ? result : result / args.length
      })
    }
  }
  return unsupported(at, name)
}

function colorCall(graph: Graph, call: Call, args: Cell[]) {
  const { at, name } = call
  const rgb = name === 'color.rgb'
  if (rgb) {
    positional(call, 3, 4)
  } else if (name === 'color.new') {
    positional(call, 2)
  } else {
    unsupported(at, name)
  }
  for (const [i, arg] of args.entries()) {
    const pos = call.args[i].expr.at
    if (!rgb && i === 0) {
      requireType(pos, arg, 'color')
    } else {
      requireType(pos, arg, 'number')
      if (arg.mode !== 'series' && Number.isFinite(arg.value)) {
        numeric(pos, arg, 0, i === (rgb ? 3 : 1) ? 100 : 255)
      }
    }
  }
  const channel = (arg: Cell) => Math.round(Math.min(255, Math.max(0, arg.value)))
  return graph.derive(at, 'color', args, () => {
    if (args.some((arg) => !Number.isFinite(arg.value))) {
      return Number.NaN
    }
    const transparency = Math.min(100, Math.max(0, args[rgb ? 3 : 1]?.value ?? 0))
    const color = rgb
      ? channel(args[0]) * 65536 + channel(args[1]) * 256 + channel(args[2])
      : args[0].value >>> 8
    return color * 256 + Math.round((255 * (100 - transparency)) / 100)
  })
}

export function scalarCall(graph: Graph, call: Call, args: Cell[]): Cell {
  const { at, name } = call
  const [arg, replacement] = args
  switch (name) {
    case 'na':
      positional(call, 1)
      return graph.derive(at, 'bool', args, () => Number(!Number.isFinite(arg.value)))
    case 'nz': {
      positional(call, 1, 2)
      const fallback =
        replacement ??
        (arg.type === 'string'
          ? graph.string('')
          : constant(0, arg.type === 'na' ? 'number' : arg.type))
      const type = commonType(at, arg, fallback)
      return graph.derive(at, type, args, () =>
        Number.isFinite(arg.value) ? arg.value : fallback.value
      )
    }
    case 'fixnan': {
      positional(call, 1)
      graph.stateful(at)
      let previous = Number.NaN
      const slot = graph.series(arg.type)
      graph.emit(at, (frame) => {
        slot.value = Number.isFinite(arg.value) ? arg.value : previous
        if (frame.commit) {
          previous = slot.value
        }
      })
      return slot
    }
  }
  return name.startsWith('color.') ? colorCall(graph, call, args) : mathCall(graph, call, args)
}
