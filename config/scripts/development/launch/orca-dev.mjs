#!/usr/bin/env node
import './aie-launch-check.mjs'

import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  ensurePosixDevCliReplayShim,
  isRuntimeStartingDevCliCommand,
  prepareDevCliTerminalWrappers
} from './dev-cli-terminal-wrapper.mjs'
import {
  canonicalizeFilesystemPath,
  resolveDevCliUserDataPath
} from '../instance-isolation/dev-instance-isolation.mjs'

const scriptPath = realpathSync(import.meta.filename)
const scriptDir = path.dirname(scriptPath)
const repoRoot = path.resolve(scriptDir, '..', '..', '..', '..')
const cliEntry = path.join(repoRoot, 'out', 'cli', 'index.js')

// Why: a production `orca` launcher marks its hop with this; it means nothing to the dev CLI.
delete process.env.ORCA_CLI_HANDOFF

if (!existsSync(cliEntry)) {
  console.error("loupist-aie-dev: CLI not built yet. Run 'pnpm run build:cli' first.")
  process.exit(1)
}

// Why: target the profile this checkout's `pnpm dev` uses (per-worktree in linked worktrees).
const hadSessionCliCommand = Boolean(process.env.ORCA_CLI_COMMAND)
process.env.ORCA_USER_DATA_PATH = resolveDevCliUserDataPath({ repoRoot })
// Why: runtimes started by `orca-dev open`/`serve` export their owning checkout to sessions.
process.env.ORCA_DEV_REPO_ROOT = canonicalizeFilesystemPath(repoRoot)
process.env.LOUPIST_AIE_USER_DATA_PATH = process.env.ORCA_USER_DATA_PATH
process.env.ORCA_DEV_CLI_INVOCATION = '1'

const electronExecutable = getElectronExecutable()
if (!process.env.ORCA_APP_EXECUTABLE && isRunnableFile(electronExecutable)) {
  process.env.ORCA_APP_EXECUTABLE = electronExecutable
  process.env.ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT = '1'
}

const resolvedElectronExecutable = process.env.ORCA_APP_EXECUTABLE ?? electronExecutable
const cliArgs = process.argv.slice(2)
// Why: only runtime-starting commands (`serve`/`open`) should write `<profile>/cli/bin` shims;
// read-only and subcommand runs must not repoint another checkout's profile shims.
prepareDevCliTerminalWrappers({
  repoRoot,
  userDataPath: process.env.ORCA_USER_DATA_PATH,
  electronExecutable: resolvedElectronExecutable,
  writeUserDataBin: isRuntimeStartingDevCliCommand(cliArgs)
})

// Why: recovery commands must replay through the resolved profile's own shim rather than
// orca-dev.mjs (which recomputes the profile from ambient env and out/dev-instance.json).
// Windows keeps its existing behavior until native dev launcher replay lands separately.
if (hadSessionCliCommand && process.platform !== 'win32') {
  process.env.ORCA_CLI_COMMAND = ensurePosixDevCliReplayShim({
    repoRoot,
    userDataPath: process.env.ORCA_USER_DATA_PATH,
    electronExecutable: resolvedElectronExecutable
  })
}

const result = spawnSync(process.execPath, [cliEntry, ...cliArgs], {
  stdio: 'inherit',
  env: process.env
})

if (result.signal) {
  process.kill(process.pid, result.signal)
}
process.exit(result.status ?? (result.error ? 1 : 0))

function getElectronExecutable() {
  if (process.platform === 'win32') {
    return path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron.exe')
  }
  return path.join(repoRoot, 'node_modules', '.bin', 'electron')
}

function isRunnableFile(candidate) {
  try {
    const stats = statSync(candidate)
    if (!stats.isFile()) {
      return false
    }
    if (process.platform === 'win32') {
      return true
    }
    accessSync(candidate, constants.X_OK)
    return true
  } catch {
    return false
  }
}
