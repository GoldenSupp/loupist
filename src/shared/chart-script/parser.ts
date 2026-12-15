import { fail, maxDepth, unsupported, type Position } from './diagnostic'
import { lex, type Token } from './lexer'

export type Call = {
  kind: 'call'
  at: Token
  name: string
  args: { name?: string; expr: Expr }[]
}
export type Expr =
  | Call
  | ({ at: Token } & (
      | { kind: 'literal' }
      | { kind: 'name'; name: string }
      | { kind: 'unary'; value: Expr }
      | { kind: 'binary'; left: Expr; right: Expr }
      | { kind: 'choice'; test: Expr; yes: Expr; no: Expr }
      | { kind: 'history'; series: Expr; offset: Expr }
      | { kind: 'list'; items: Expr[] }
    ))

export type Statement = { at: Token } & (
  | {
      kind: 'set'
      names: Token[]
      update: boolean
      persistent: boolean
      type?: string
      value: Expr
    }
  | { kind: 'expr'; value: Expr }
  | { kind: 'def'; params: Token[]; body: Statement[] }
  | { kind: 'if'; test: Expr; yes: Statement[]; no: Statement[] }
  | { kind: 'while'; test: Expr; body: Statement[] }
  | { kind: 'for'; index: Token; from: Expr; to: Expr; step?: Expr; body: Statement[] }
)

const precedence = new Map(
  Object.entries({
    or: 1,
    and: 2,
    '==': 3,
    '!=': 3,
    '<': 4,
    '>': 4,
    '<=': 4,
    '>=': 4,
    '+': 5,
    '-': 5,
    '*': 6,
    '/': 6,
    '%': 6
  })
)

export function parse(source: string): Statement[] {
  const tokens = lex(source)
  let pos = 0
  let depth = 0
  const next = () => tokens[pos]
  const advance = () => tokens[pos++]
  const match = (text: string) =>
    (next().kind === 'op' || next().kind === 'id') && next().text === text
  const take = (text: string) => {
    if (!match(text)) {
      return false
    }
    pos++
    return true
  }
  function requireToken(text: string) {
    if (!take(text)) {
      fail(next(), 'SYNTAX_ERROR', `Expected ${text}.`)
    }
  }
  function name() {
    if (next().kind !== 'id') {
      fail(next(), 'SYNTAX_ERROR', 'Choose a name here.')
    }
    return advance()
  }
  function limit(at: Position) {
    if (++depth > maxDepth) {
      fail(at, 'LIMIT_EXCEEDED', 'Reduce expression or block nesting.')
    }
  }
  function group<T>(close: string, item: () => T) {
    const items: T[] = []
    while (!take(close)) {
      items.push(item())
      if (take(close)) {
        break
      }
      requireToken(',')
    }
    return items
  }
  function primary(): Expr {
    const at = next()
    if (take('(')) {
      const inner = expression()
      requireToken(')')
      return inner
    }
    if (take('[')) {
      return { kind: 'list', at, items: group(']', () => expression()) }
    }
    if (take('+') || take('-') || take('not')) {
      return { kind: 'unary', at, value: expression(7) }
    }
    if (at.kind === 'string' || at.kind === 'number' || at.kind === 'color') {
      advance()
      return { kind: 'literal', at }
    }
    if (at.kind !== 'id') {
      fail(at, 'SYNTAX_ERROR', 'Expected an expression.')
    }
    advance()
    let id = at.text
    if (take('.')) {
      id += `.${name().text}`
      if (match('.')) {
        unsupported(next(), 'nested property access')
      }
    }
    if (!take('(')) {
      return { kind: 'name', at, name: id }
    }
    const args = group(')', () => {
      const key = next().kind === 'id' && tokens[pos + 1]?.text === '=' ? advance().text : undefined
      if (key) {
        requireToken('=')
      }
      return { name: key, expr: expression() }
    })
    if (args.length > 32) {
      fail(at, 'LIMIT_EXCEEDED', 'Use at most 32 arguments.')
    }
    return { kind: 'call', at, name: id, args }
  }
  function expression(min = 0): Expr {
    limit(next())
    let left = primary()
    while (match('[')) {
      const at = advance()
      const offset = expression()
      if (offset.kind === 'literal' && offset.at.kind === 'string') {
        unsupported(at, 'property access')
      }
      requireToken(']')
      left = { kind: 'history', series: left, offset, at }
    }
    while (true) {
      const at = next()
      const priority = at.kind === 'id' || at.kind === 'op' ? precedence.get(at.text) : undefined
      if (!priority || priority < min) {
        break
      }
      advance()
      const right = expression(priority + 1)
      left = { kind: 'binary', at, left, right }
    }
    if (min === 0 && match('?')) {
      const at = advance()
      const yes = expression()
      requireToken(':')
      left = { kind: 'choice', at, test: left, yes, no: expression() }
    }
    depth--
    return left
  }
  function newline() {
    if (match('.') || match('(')) {
      unsupported(next(), 'indirect calls or property access')
    }
    if (next().kind !== 'newline') {
      fail(next(), 'SYNTAX_ERROR', 'Expected the end of the line.')
    }
    advance()
  }
  function block() {
    newline()
    if (next().kind !== 'indent') {
      fail(next(), 'SYNTAX_ERROR', 'Indent the body of this block.')
    }
    advance()
    const body = statements()
    advance()
    return body
  }
  function conditional(): Statement {
    const at = advance()
    limit(at)
    const test = expression()
    const yes = block()
    const no = take('else') ? (match('if') ? [conditional()] : block()) : []
    depth--
    return { kind: 'if', at, test, yes, no }
  }
  function statement(): Statement {
    const at = next()
    if (match('if')) {
      return conditional()
    }
    if (take('while')) {
      return { at, kind: 'while', test: expression(), body: block() }
    }
    if (take('for')) {
      const index = name()
      requireToken('=')
      const from = expression()
      requireToken('to')
      const to = expression()
      const step = take('by') ? expression() : undefined
      return { at, kind: 'for', index, from, to, step, body: block() }
    }
    const persistent = take('var')
    const type =
      ['float', 'int', 'bool', 'string', 'color'].some(match) && tokens[pos + 1]?.kind === 'id'
        ? advance().text
        : undefined
    if (
      match('[') ||
      persistent ||
      type ||
      (at.kind === 'id' && ['=', ':='].includes(tokens[pos + 1]?.text))
    ) {
      const names = take('[') ? group(']', name) : [name()]
      const update = take(':=')
      if (!update) {
        requireToken('=')
      }
      if (!names.length || (update && (names.length !== 1 || persistent || type))) {
        fail(at, 'SYNTAX_ERROR', 'Use := to update one existing variable.')
      }
      const value = expression()
      newline()
      return { at, kind: 'set', names, update, persistent, type, value }
    }
    const value = expression()
    if (value.kind === 'call' && take('=>')) {
      if (value.name.includes('.')) {
        unsupported(at, 'custom namespaces')
      }
      const params = value.args.map(({ name, expr }) => {
        if (name || expr.kind !== 'name' || expr.name.includes('.')) {
          fail(expr.at, 'SYNTAX_ERROR', 'Use a name for each parameter.')
        }
        return expr.at
      })
      if (next().kind === 'newline') {
        return { at, kind: 'def', params, body: block() }
      }
      const inner = expression()
      newline()
      return { at, kind: 'def', params, body: [{ at: inner.at, kind: 'expr', value: inner }] }
    }
    newline()
    return { at, kind: 'expr', value }
  }
  function statements() {
    const list: Statement[] = []
    while (next().kind !== 'dedent' && next().kind !== 'end') {
      list.push(statement())
    }
    return list
  }
  return statements()
}
