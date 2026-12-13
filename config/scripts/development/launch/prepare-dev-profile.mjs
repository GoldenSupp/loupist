import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'

export function createFreshProfile(dir, keepFresh) {
  mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 })
  mkdirSync(dir, { mode: 0o700 })
  if (!keepFresh) {
    const { dev, ino } = lstatSync(dir)
    process.once('exit', () => {
      const stat = lstatSync(dir, { throwIfNoEntry: false })
      if (stat?.isDirectory() && stat.dev === dev && stat.ino === ino) {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  }
}

export function ensureDevCli(repoRoot) {
  if (!existsSync(path.join(repoRoot, 'out', 'cli', 'index.js'))) {
    execFileSync(
      process.execPath,
      [path.join(repoRoot, 'config/scripts/cli-build/build-cli.mjs')],
      {
        cwd: repoRoot,
        stdio: 'inherit'
      }
    )
  }
}
