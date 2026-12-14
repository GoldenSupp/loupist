export async function* boundedInput(
  input: AsyncIterable<Uint8Array>,
  lines: boolean,
  limit = 1048576
) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let chunks: Buffer[] = []
  for await (const bytes of input) {
    let rest = Buffer.from(bytes)
    while (rest.length) {
      const end = lines ? rest.indexOf(10) : -1
      const data = end < 0 ? rest : rest.subarray(0, end)
      size += data.length
      if (size > limit) {
        throw new Error('frame_too_large')
      }
      chunks.push(data)
      if (end < 0) {
        break
      }
      const line = decoder.decode(Buffer.concat(chunks)).trim()
      if (line) {
        yield line
      }
      chunks = []
      size = 0
      rest = rest.subarray(end + 1)
    }
  }
  const tail = decoder.decode(Buffer.concat(chunks)).trim()
  if (tail) {
    yield tail
  }
}
