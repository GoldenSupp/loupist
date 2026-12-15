import type { Calculate } from './rolling'
import type { PlotRow } from './model'

// A compressed binary radix tree bounds lookups to 64 bits even for a long CCI window.
type Branch = {
  low: number
  count: number
  excess: number
  prefix: number
  left?: Branch
  right?: Branch
}

const bits = new DataView(new ArrayBuffer(16))
function commonPrefix(a: number, b: number) {
  // Both encodings of zero must occupy the same numeric leaf.
  bits.setFloat64(0, a === 0 ? 0 : a)
  bits.setFloat64(8, b === 0 ? 0 : b)
  const hi = bits.getUint32(0) ^ bits.getUint32(8)
  return hi ? Math.clz32(hi) : 32 + Math.clz32(bits.getUint32(4) ^ bits.getUint32(12))
}

function branch(prefix: number, left: Branch, right: Branch): Branch {
  return {
    low: left.low,
    count: left.count + right.count,
    excess: left.excess + right.excess + (right.low - left.low) * right.count,
    prefix,
    left,
    right
  }
}

function change(node: Branch | undefined, value: number, delta: 1 | -1): Branch | undefined {
  const prefix = node ? commonPrefix(node.low, value) : 0
  if (!node || prefix < node.prefix) {
    const leaf: Branch = { low: value, count: 1, excess: 0, prefix: 64 }
    if (!node) {
      return leaf
    }
    return value < node.low ? branch(prefix, leaf, node) : branch(prefix, node, leaf)
  }
  if (!node.left || !node.right) {
    node.count += delta
    return node.count ? node : undefined
  }
  if (prefix > node.prefix) {
    const left = change(node.left, value, delta)
    return left ? branch(node.prefix, left, node.right) : node.right
  }
  const right = change(node.right, value, delta)
  return right ? branch(node.prefix, node.left, right) : node.left
}

function absoluteSum(node: Branch, mean: number): number {
  const { left, right } = node
  if (!left || !right) {
    return Math.abs(node.low - mean) * node.count
  }
  if (mean < right.low) {
    return absoluteSum(left, mean) + right.excess + (right.low - mean) * right.count
  }
  return absoluteSum(right, mean) + (mean - left.low) * left.count - left.excess
}

export function commodity(n: number): Calculate {
  if (n === 1) {
    return () => ({})
  }
  const ring = new Float64Array(n - 1)
  let index = 0
  let window: Branch | undefined
  return ({ source }, commit): PlotRow => {
    let value = Number.NaN
    if (window && window.count === n - 1) {
      const mean = window.low + (window.excess + (source - window.low)) / n
      const deviation = (absoluteSum(window, mean) + Math.abs(source - mean)) / n
      if (deviation > 0) {
        value = (source - mean) / (0.015 * deviation)
      }
    }
    if (commit) {
      const slot = index % ring.length
      if (index >= ring.length) {
        window = change(window, ring[slot], -1)
      }
      ring[slot] = source
      window = change(window, source, 1)
      index++
    }
    return { cci: value }
  }
}
