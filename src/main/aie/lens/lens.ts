import { z } from 'zod'
import { id, time } from '../../../shared/rpc-contract/aie-execution-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key } from '../contract'
import { identity, resolution } from '../knowledge-boundary'

const decimalPattern = /^-?\d+(?:\.\d+)?$/
const head = lazyZodSchema(() =>
  z.strictObject({
    schema: z.literal(1),
    scope: identity,
    publishedRevision: time.positive(),
    definitionRevision: time.positive(),
    fingerprint: resolution.shape.fingerprint,
    seq: time.positive()
  })
)

export type LensHead = z.infer<typeof head>

// The graph host owns this capability and invalidates it before changing access.
export type LensGrant = {
  signal: AbortSignal
  current(): LensInput | undefined
}

export function current(grant: LensGrant, expected: LensHead): boolean {
  if (!grant?.signal || grant.signal.aborted || !grant.current) {
    return false
  }
  const live = grant.current()?.head
  return !!live && key('lens.head', live) === key('lens.head', expected) && !grant.signal.aborted
}

const projection = lazyZodSchema(() => {
  const ref = z.strictObject({ id, revision: time.positive() })
  const citation = resolution.shape.document.options[1].shape.pins.element.refine(
    ({ selection }) => selection.start < selection.end && selection.end <= 256 * 1024
  )
  const decimal = z.string().max(130).regex(decimalPattern)
  const scalar = z.union([z.boolean(), z.int(), z.string().max(4096)])
  const predicate = z.strictObject({
    stream: id,
    test: z.union([
      z.strictObject({ op: z.literal('equals'), value: scalar }),
      z.strictObject({ op: z.enum(['above', 'below']), decimal })
    ])
  })
  const reading = z.strictObject({
    stream: id,
    revision: time.positive(),
    value: scalar,
    provenance: z
      .strictObject({
        origin: z.literal('user-entered'),
        unitBasis: z.literal('user-declared-literal'),
        measurement: z.string().min(1).max(256),
        unit: z.string().min(1).max(256)
      })
      .optional(),
    citation,
    citationRef: ref,
    node: ref,
    edge: ref.extend({ from: ref, to: ref }).optional()
  })
  const computation = z.strictObject({
    id,
    requires: z.array(id).max(16),
    support: z.array(predicate).max(16),
    counter: z.array(predicate).max(16),
    userEdit: z.strictObject({ revision: time.positive(), text: z.string().max(8192) }).optional()
  })
  return z.strictObject({
    head,
    computations: z.array(computation).min(1).max(256),
    readings: z.array(reading).max(512)
  })
})

export type LensInput = z.infer<typeof projection>
type Computation = LensInput['computations'][number]
type Reading = LensInput['readings'][number]
type Predicate = Computation['support'][number]
type Finding = {
  id: string
  state: 'supported' | 'contradicted' | 'unmet' | 'blocked'
  requires: string[]
  edited: boolean
  evidence: Omit<Reading, 'value'>[]
  counterexamples: string[]
  digest: string
}

export function matchesTest(test: Predicate['test'], value: Reading['value']) {
  const actual = String(value)
  const expected = test.op === 'equals' ? String(test.value) : test.decimal
  if ([actual, expected].some((v) => v.length > 130 || !decimalPattern.test(v))) {
    return test.op === 'equals' ? test.value === value : undefined
  }
  const [left, fraction = ''] = actual.split('.')
  const [right, threshold = ''] = expected.split('.')
  const scale = Math.max(fraction.length, threshold.length)
  const a = BigInt(left + fraction.padEnd(scale, '0'))
  const b = BigInt(right + threshold.padEnd(scale, '0'))
  return test.op === 'equals' ? a === b : test.op === 'above' ? a > b : a < b
}

function compute(node: Computation, parents: Finding[], readings: Map<string, Reading>): Finding {
  const evidence = new Map<string, Omit<Reading, 'value'>>()
  let blocked = parents.some((parent) => parent.state !== 'supported')
  function check(predicate: Predicate) {
    const reading = readings.get(predicate.stream)
    if (!reading) {
      blocked = true
      return false
    }
    const { value, ...reference } = reading
    evidence.set(reading.stream, reference)
    const result = matchesTest(predicate.test, value)
    blocked ||= result === undefined
    return result
  }
  const supported = node.support.map(check).every(Boolean)
  const counterexamples = [...new Set(node.counter.filter(check).map((item) => item.stream))]
  let state: Finding['state'] = supported ? 'supported' : 'unmet'
  if (blocked) {
    state = 'blocked'
  } else if (counterexamples.length) {
    state = 'contradicted'
  }
  const sources = [...evidence.values()]
  return {
    id: node.id,
    requires: node.requires,
    edited: !!node.userEdit || parents.some((parent) => parent.edited),
    state,
    evidence: sources,
    counterexamples,
    digest: key(
      'lens.finding',
      node,
      parents.map((p) => p.digest),
      sources,
      state,
      counterexamples
    )
  }
}

// A projection contains only currently resolvable heads. Absence never selects an older witness.
export function evaluateLens(grant: LensGrant, expected: LensHead) {
  if (!grant?.signal || grant.signal.aborted || !grant.current) {
    return
  }
  const input = grant.current()
  if (
    !input ||
    !Array.isArray(input.computations) ||
    input.computations.length > 256 ||
    input.readings?.length > 512 ||
    input.computations.some(
      (node) =>
        node?.requires?.length > 16 || node?.support?.length > 16 || node?.counter?.length > 16
    )
  ) {
    return
  }
  const parsed = projection.safeParse(input)
  if (
    !parsed.success ||
    grant.signal.aborted ||
    key('lens.head', expected) !== key('lens.head', parsed.data.head)
  ) {
    return
  }
  const { head, computations, readings } = parsed.data
  const byStream = new Map(readings.map((reading) => [reading.stream, reading]))
  const byId = new Map(computations.map((node) => [node.id, node]))
  if (byId.size !== computations.length || byStream.size !== readings.length) {
    return
  }
  const children = new Map<string, Computation[]>()
  const remaining = new Map<string, number>()
  for (const node of computations) {
    if (
      (!node.support.length && !node.requires.length) ||
      new Set(node.requires).size !== node.requires.length
    ) {
      return
    }
    remaining.set(node.id, node.requires.length)
    for (const parent of node.requires) {
      if (!byId.has(parent)) {
        return
      }
      const dependents = children.get(parent) ?? []
      dependents.push(node)
      children.set(parent, dependents)
    }
  }
  const ready = computations.filter((node) => node.requires.length === 0)
  const findings = new Map<string, Finding>()
  const edits = new Map<string, NonNullable<Computation['userEdit']>>()
  for (const node of ready) {
    const parents = node.requires.map((parent) => findings.get(parent)!)
    findings.set(node.id, compute(node, parents, byStream))
    if (node.userEdit) {
      edits.set(node.id, node.userEdit)
    }
    for (const child of children.get(node.id) ?? []) {
      const count = remaining.get(child.id)! - 1
      remaining.set(child.id, count)
      if (!count) {
        ready.push(child)
      }
    }
  }
  if (findings.size !== computations.length) {
    return
  }
  return { head, findings, edits }
}
