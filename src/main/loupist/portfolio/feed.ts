import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import { spawnProcess } from '@orca/process-host'
import { createPosixGroupTermination } from '@orca/process-host/posix-group-termination'
import { forceTerminateProcessTree } from '@orca/process-host/process-tree-termination'
import { boundedInput } from '../../../shared/loupist/input'
import { portfolioFrame, type PortfolioFrame } from '../../../shared/rpc-contract/loupist-params'
import { requireThat } from '../../aie/contract'

async function nodePath() {
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(folder)) {
      continue
    }
    const file = await realpath(
      join(folder, process.platform === 'win32' ? 'node.exe' : 'node')
    ).catch(() => null)
    if (file && (await lstat(file)).isFile()) {
      return file
    }
  }
  throw new Error('Node unavailable')
}

export async function pinScript(file: string, cwd: string) {
  const script = await realpath(file)
  const interpreter = await nodePath()
  const info = await lstat(interpreter, { bigint: true })
  const handle = await open(
    script,
    constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0)
  )
  try {
    const stat = await handle.stat()
    requireThat(
      stat.isFile() && stat.size > 0 && stat.size <= 1048576 && stat.nlink === 1,
      'invalid_script'
    )
    const bytes = Buffer.alloc(stat.size + 1)
    requireThat((await handle.read(bytes)).bytesRead === stat.size, 'stale')
    const source = bytes.subarray(0, stat.size)
    const digest = createHash('sha256').update(source).digest('hex')
    return {
      script,
      interpreter,
      identity: [info.dev, info.ino, info.ctimeNs, info.size].join('-'),
      cwd: await realpath(cwd),
      digest,
      source
    }
  } finally {
    await handle.close()
  }
}
type Pin = Awaited<ReturnType<typeof pinScript>>
export async function verifyScript(pin: Pin) {
  const live = await pinScript(pin.script, pin.cwd)
  requireThat(
    live.script === pin.script &&
      live.cwd === pin.cwd &&
      live.interpreter === pin.interpreter &&
      live.identity === pin.identity &&
      live.digest === pin.digest,
    'script_changed'
  )
}
export async function supervise(
  pin: Pin,
  signal: AbortSignal,
  accept: (frame: PortfolioFrame) => Promise<boolean>
) {
  await verifyScript(pin)
  signal.throwIfAborted()
  const child = spawnProcess({
    program: pin.interpreter,
    args: ['--permission', '--input-type=module', '-'],
    cwd: pin.cwd,
    env: {},
    stdio: 'pipe',
    detached: process.platform !== 'win32',
    timeoutMs: 3600000
  })
  const group = process.platform === 'win32' ? null : createPosixGroupTermination(child, () => {})
  const stop = () => {
    if (group) {
      void group.stop()
    } else {
      void forceTerminateProcessTree(child)
    }
  }
  signal.addEventListener('abort', stop, { once: true })
  child.on('error', stop)
  child.stdin.on('error', stop)
  child.stderr.resume()
  child.stdin.end(pin.source)
  try {
    let start = Date.now(),
      count = 0
    for await (const line of boundedInput(child.stdout, true)) {
      if (Date.now() - start >= 1000) {
        count = 0
        start = Date.now()
      }
      requireThat(++count <= 10, 'rate_limit')
      await verifyScript(pin)
      signal.throwIfAborted()
      const frame = portfolioFrame.parse(JSON.parse(line))
      if (!(await accept(frame))) {
        break
      }
    }
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
    group?.close()
  }
}
