import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { parseShellArgs } from '../../shared/shell-args'
import { basename, dirname, join, delimiter, isAbsolute, relative, resolve, sep } from 'node:path'
import { spawnProcess } from '@orca/process-host'
import { createPosixGroupTermination } from '@orca/process-host/posix-group-termination'
import { forceTerminateProcessTree } from '@orca/process-host/process-tree-termination'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { getBundledLauncherPath } from '../cli/packaged-assets/bundled-cli-launcher-path'
import { DEV_COMMAND_NAME, DEV_LAUNCHER_DIR } from '../cli/installation/cli-install-constants'
import type { Definition, ProgramRun } from '../../shared/rpc-contract/program-params'
import { redactSecretLike } from '../../shared/crash-reporting/crash-report-redaction'
import { requireThat } from '../aie/contract'

function environment() {
  const env: Record<string, string> = {}
  for (const name of [
    'HOME',
    'USER',
    'USERPROFILE',
    'SystemRoot',
    'ComSpec',
    'PATHEXT',
    'LOCALAPPDATA',
    'APPDATA',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'TZ',
    'ORCA_BACKGROUND_LAUNCH'
  ]) {
    const value = process.env[name]
    if (value) {
      env[name] = value
    }
  }
  env.PATH = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter)
  if (hasAppEnvironment()) {
    const app = getAppEnvironment()
    const launcher =
      app.getCliLauncherPath?.() ??
      (app.isPackaged()
        ? getBundledLauncherPath(process.platform, process.resourcesPath)
        : join(
            app.getPath('userData'),
            ...DEV_LAUNCHER_DIR,
            process.platform === 'win32' ? `${DEV_COMMAND_NAME}.cmd` : DEV_COMMAND_NAME
          ))
    if (launcher) {
      env.LOUPIST_CLI_COMMAND = launcher
      env.PATH = [dirname(launcher), env.PATH].filter(Boolean).join(delimiter)
    }
  }
  return env
}

function within(root: string, path: string) {
  const part = relative(root, path)
  return !isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`)
}

export async function programTarget(workspace: string, p: Definition, approve: boolean) {
  const root = await realpath(workspace)
  const cwd = await realpath(resolve(workspace, p.cwd))
  requireThat(within(root, cwd) && (await stat(cwd)).isDirectory(), 'invalid_directory')
  const hash = createHash('sha256').update(JSON.stringify(cwd))
  let file: string | undefined
  const commandPath =
    p.command.includes('/') || (process.platform === 'win32' && p.command.includes('\\'))
  const candidates = new Set([...(commandPath ? [p.command] : []), ...p.args])
  if (/^(?:ba|da|z|k)?sh$|^(?:cmd|powershell|pwsh)(?:\.exe)?$/i.test(basename(p.command))) {
    const flag = p.args.findIndex((arg) => /^(?:-\w*c|\/c|-command)$/i.test(arg))
    if (flag !== -1 && p.args[flag + 1]) {
      for (const word of parseShellArgs(p.args[flag + 1])) {
        candidates.add(word)
      }
      requireThat(candidates.size <= 128, 'too_many_arguments')
    }
  }
  let remaining = 64 * 1024 * 1024
  for (const raw of candidates) {
    const arg = raw.startsWith('-') && raw.includes('=') ? raw.slice(raw.indexOf('=') + 1) : raw
    if (!arg) {
      continue
    }
    const path = resolve(cwd, arg)
    if (!within(root, path)) {
      continue
    }
    const target = await realpath(path).catch((error: NodeJS.ErrnoException) => {
      if (['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'EINVAL'].includes(error.code ?? '')) {
        return null
      }
      throw error
    })
    if (!target || !(await stat(target)).isFile()) {
      continue
    }
    requireThat(within(root, target), 'invalid_script')
    file ??= target
    if (!approve) {
      break
    }
    const handle = await open(
      target,
      constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0)
    )
    try {
      const info = await handle.stat()
      remaining -= info.size
      requireThat(info.isFile() && remaining >= 0, 'invalid_script')
      hash.update(JSON.stringify([arg, target, info.size]))
      for await (const chunk of handle.createReadStream({ autoClose: false, end: info.size })) {
        hash.update(chunk)
      }
    } finally {
      await handle.close()
    }
  }
  return { cwd, file, digest: hash.digest('hex') }
}

const LOG_BYTES = 16384
export function launch(p: Definition, cwd: string) {
  const child = spawnProcess({
    program: p.command,
    args: p.args,
    cwd,
    env: environment(),
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const ring = Buffer.alloc(LOG_BYTES)
  let cursor = 0
  let length = 0
  const append = (chunk: Buffer) => {
    const bytes = chunk.subarray(-LOG_BYTES)
    const first = bytes.copy(ring, cursor)
    bytes.copy(ring, 0, first)
    cursor = (cursor + bytes.length) % LOG_BYTES
    length = Math.min(LOG_BYTES, length + bytes.length)
  }
  const started = Date.now()
  const group =
    process.platform === 'win32' ? undefined : createPosixGroupTermination(child, () => {})
  let cleanup: Promise<boolean> | undefined
  const stop = () => (cleanup ??= group ? group.stop() : forceTerminateProcessTree(child))
  const done = new Promise<void>((resolve) => {
    child.once('error', (error: NodeJS.ErrnoException) => append(Buffer.from(error.code ?? 'EIO')))
    child.once('exit', () => {
      if (group) {
        void stop()
      }
    })
    child.once('close', () => {
      group?.close()
      resolve()
    })
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on('data', append)
      stream?.on('error', () => void stop())
    }
  }).then(async () => {
    if (cleanup) {
      requireThat(await cleanup, 'termination_failed')
    }
  })
  const snapshot = (finished = false, includeLog = true): ProgramRun => {
    if (!includeLog) {
      return { started, log: '' }
    }
    const tail =
      length < LOG_BYTES
        ? ring.subarray(0, length)
        : Buffer.concat([ring.subarray(cursor), ring.subarray(0, cursor)])
    let start = 0
    while ((tail[start] & 192) === 128) {
      start++
    }
    let log = redactSecretLike(tail.subarray(start).toString('utf8'))
    if (Buffer.byteLength(log) > LOG_BYTES) {
      log = log.slice(-Math.floor(LOG_BYTES / 3))
    }
    return {
      started,
      log,
      ...(finished ? { ended: Date.now(), exitCode: child.exitCode, signal: child.signalCode } : {})
    }
  }
  return { snapshot, done, stop }
}
