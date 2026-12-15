// Host logarithms and exponentials can differ by an ulp across V8 builds.
const bits = new DataView(new ArrayBuffer(8))
const log2High = 0.6931471805582987
const log2Low = 1.6465949582897082e-12

export function naturalLog(x: number) {
  if (!(x > 0) || !Number.isFinite(x)) {
    return Number.NaN
  }
  const tiny = x < 2.2250738585072014e-308
  bits.setFloat64(0, tiny ? x * 4503599627370496 : x)
  const high = bits.getUint32(0)
  let exponent = (high >>> 20) - 1023 - (tiny ? 52 : 0)
  bits.setUint32(0, (high & 0xfffff) | 0x3ff00000)
  let mantissa = bits.getFloat64(0)
  if (mantissa > Math.SQRT2) {
    mantissa /= 2
    exponent++
  }
  // ln(m) = 2 atanh((m−1)/(m+1)), with |z| < 0.172 after range reduction.
  const z = (mantissa - 1) / (mantissa + 1)
  const squared = z * z
  let sum = 0
  for (let i = 23; i >= 1; i -= 2) {
    sum = 1 / i + squared * sum
  }
  return exponent * log2High + (2 * z * sum + exponent * log2Low)
}

function scale(exponent: number) {
  bits.setUint32(0, (exponent + 1023) << 20)
  bits.setUint32(4, 0)
  return bits.getFloat64(0)
}

export function exponential(x: number) {
  if (x > 710) {
    return Number.POSITIVE_INFINITY
  }
  if (x < -746) {
    return 0
  }
  const exponent = Math.round(x / Math.LN2)
  const small = x - exponent * log2High - exponent * log2Low
  let sum = 1
  for (let i = 16; i > 0; i--) {
    sum = 1 + (small * sum) / i
  }
  if (exponent > 1023) {
    return sum * scale(1023) * 2
  }
  if (exponent < -1022) {
    return (sum * scale(exponent + 54)) / 18014398509481984
  }
  return sum * scale(exponent)
}

export function power(x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return Number.NaN
  }
  if (Number.isInteger(y) && Math.abs(y) <= 1024) {
    let product = 1
    let factor = y < 0 ? 1 / x : x
    for (let n = Math.abs(y); n > 0; n = Math.floor(n / 2)) {
      if (n % 2) {
        product *= factor
      }
      factor *= factor
    }
    return product
  }
  if (!x) {
    return y > 0 ? 0 : Number.NaN
  }
  if (x < 0 && !Number.isInteger(y)) {
    return Number.NaN
  }
  const value = exponential(y * naturalLog(Math.abs(x)))
  return x < 0 && y % 2 ? -value : value
}
