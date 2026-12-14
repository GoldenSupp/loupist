import { expect, it } from 'vitest'
import { rawInput } from './input'

it('preserves BOM, embedded lines, invalid UTF8 and trailing bytes across raw frames', async () => {
  async function* chunks() {
    yield Uint8Array.of(239, 187)
    yield Uint8Array.of(191, 32, 34, 13, 10, 34, 255, 0, 32)
  }
  expect([...(await rawInput(chunks(), 11))]).toEqual([
    239, 187, 191, 32, 34, 13, 10, 34, 255, 0, 32
  ])
  await expect(rawInput(chunks(), 10)).rejects.toThrow('frame_too_large')
})
