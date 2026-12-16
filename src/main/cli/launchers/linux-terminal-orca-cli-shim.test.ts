import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureLinuxTerminalOrcaCliShimDir } from './linux-terminal-orca-cli-shim'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function writeExecutable(path: string, body: string): void {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
}

function createShimFixture() {
  const root = mkdtempSync(join(tmpdir(), 'orca-cli-shim-'))
  roots.push(root)
  const resourcesPath = join(root, 'resources')
  mkdirSync(join(resourcesPath, 'bin'), { recursive: true })
  writeExecutable(join(resourcesPath, 'bin', 'loupist'), 'echo "cli $*"')
  // An AppImage mount puts its Electron binary, also named loupist, on the inherited PATH.
  const appDir = join(root, 'appdir')
  mkdirSync(appDir)
  writeExecutable(join(appDir, 'loupist'), 'echo gui; exit 133')

  const options = { userDataPath: join(root, 'userData'), resourcesPath, appImagePath: null }
  const shimDir = ensureLinuxTerminalOrcaCliShimDir(options)
  if (!shimDir) {
    throw new Error('shim dir was not created')
  }
  const env = { ...process.env, PATH: `${shimDir}:${appDir}:/usr/bin:/bin` }
  const run = (command: string) => execFileSync('bash', ['-c', command], { env }).toString()
  return { options, shimDir, run }
}

describe.skipIf(process.platform === 'win32')('ensureLinuxTerminalOrcaCliShimDir', () => {
  it('routes the advertised loupist name to the CLI ahead of a same-named GUI binary', () => {
    const { options, shimDir, run } = createShimFixture()
    expect(run('loupist claude-teams --x')).toBe('cli claude-teams --x\n')
    expect(existsSync(join(shimDir, 'orca'))).toBe(false)
    expect(existsSync(join(shimDir, 'orca-ide'))).toBe(false)

    const shim = join(shimDir, 'loupist')
    const before = statSync(shim).ino
    expect(ensureLinuxTerminalOrcaCliShimDir(options)).toBe(shimDir)
    expect(statSync(shim).ino).toBe(before)
  })

  it('restores the command when the shim dir is deleted mid-session', () => {
    const { options, shimDir, run } = createShimFixture()
    rmSync(shimDir, { recursive: true })

    expect(ensureLinuxTerminalOrcaCliShimDir(options)).toBe(shimDir)
    expect(run('loupist claude-teams')).toBe('cli claude-teams\n')
  })
})
