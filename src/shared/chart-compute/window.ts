export type Series = (value: number, commit: boolean) => number

type Kind = 'sum' | 'SMA' | 'WMA' | 'deviation' | 'high' | 'low'
type Aggregate = { n: number; total: number; moment: number }
const empty = { n: 0, total: 0, moment: 0 }

function combine(kind: Kind, left: Aggregate, right: Aggregate): Aggregate {
  if (!left.n) {
    return right
  }
  if (!right.n) {
    return left
  }
  const n = left.n + right.n
  const total = left.total + right.total
  switch (kind) {
    case 'high':
      return { n, total: Math.max(left.total, right.total), moment: 0 }
    case 'low':
      return { n, total: Math.min(left.total, right.total), moment: 0 }
    case 'deviation': {
      // Pairwise variance stores a mean and centered sum of squares, avoiding cancellation on eviction.
      const delta = right.total - left.total
      return {
        n,
        total: left.total + (delta * right.n) / n,
        moment: left.moment + right.moment + (delta * delta * left.n * right.n) / n
      }
    }
    case 'WMA':
      return { n, total, moment: left.moment + right.moment + left.n * right.total }
    case 'SMA':
    case 'sum':
      return { n, total, moment: 0 }
  }
}

function block(size: number) {
  return {
    values: new Float64Array(size),
    suffix: Array.from({ length: size + 1 }, () => empty),
    current: empty
  }
}

export function rolling(length: number, kind: Kind): Series {
  if (length === 1) {
    return (v) => (kind === 'deviation' && Number.isFinite(v) ? 0 : v)
  }
  // Build one suffix of the middle block per closed bar, ready when it becomes the oldest block.
  const size = Math.floor(length / 2)
  const single = (v: number) => ({ n: 1, total: v, moment: kind === 'WMA' ? v : 0 })
  let oldest = block(size)
  let middle = block(size)
  let newest = block(size)
  let index = 0
  return (v, commit) => {
    if (!Number.isFinite(v)) {
      if (commit) {
        index = 0
        newest.current = empty
      }
      return Number.NaN
    }
    const slot = index % size
    const current = combine(kind, newest.current, single(v))
    const need = length - size - current.n
    const ready = index + 1 >= length
    const window = ready
      ? combine(kind, oldest.suffix[need], combine(kind, middle.current, current))
      : empty
    if (commit) {
      newest.values[slot] = v
      newest.current = current
      const next = single(middle.values[size - slot - 1])
      middle.suffix[slot + 1] = combine(kind, next, middle.suffix[slot])
      index++
      if (current.n === size) {
        const recycled = oldest
        oldest = middle
        middle = newest
        newest = recycled
        newest.current = empty
      }
    }
    if (!ready) {
      return Number.NaN
    }
    switch (kind) {
      case 'SMA':
        return window.total / length
      case 'WMA':
        return (2 * window.moment) / (length * (length + 1))
      case 'deviation':
        return Math.sqrt(window.moment / length)
      case 'high':
      case 'low':
      case 'sum':
        return window.total
    }
  }
}

export function lagged(length: number): Series {
  const ring = new Float64Array(length)
  let index = 0
  return (v, commit) => {
    const slot = index % length
    const result = index >= length ? ring[slot] : Number.NaN
    if (commit) {
      ring[slot] = v
      index++
    }
    return result
  }
}
