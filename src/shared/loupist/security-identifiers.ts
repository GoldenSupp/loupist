function digitSum(value: number) {
  return Math.floor(value / 10) + (value % 10)
}

export function validFigi(value: string) {
  if (!/^(?!BS|BM|GG|GB|GH|KY|VG)[B-DF-HJ-NP-TV-Z]{2}G[0-9B-DF-HJ-NP-TV-Z]{8}\d$/.test(value)) {
    return false
  }
  let sum = Number(value[11])
  for (let i = 0; i < 11; i++) {
    sum += digitSum(Number.parseInt(value[i], 36) * (1 + (i % 2)))
  }
  return sum % 10 === 0
}

export function validIsin(value: string) {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(value)) {
    return false
  }
  const digits = value.replace(/[A-Z]/g, (letter) => String(Number.parseInt(letter, 36)))
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    sum += digitSum(Number(digits[digits.length - 1 - i]) * (1 + (i % 2)))
  }
  return sum % 10 === 0
}

export function validLei(value: string) {
  if (!/^[A-Z0-9]{18}\d{2}$/.test(value)) {
    return false
  }
  const digits = value.replace(/[A-Z]/g, (letter) => String(Number.parseInt(letter, 36)))
  return BigInt(digits) % 97n === 1n
}
