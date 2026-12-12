#!/usr/bin/env node

import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import product from '../../../../src/shared/app-lifecycle/identity/aie-product.json' with { type: 'json' }
import { windowsDesktopLauncher } from '../../../windows-desktop-launcher.cjs'
import { compileWindowsRustExecutable } from './windows-rust-executable-build.mjs'

function readArg(name) {
  const index = process.argv.indexOf(name)
  return index !== -1 ? process.argv[index + 1] : undefined
}

export function windowsCliLauncherTarget(
  crateRoot,
  output = join(crateRoot, '.build', 'loupist-aie.exe')
) {
  // Only the standalone server distribution requests the orca.exe target.
  switch (basename(output)) {
    case 'orca.exe':
      return { cli: 'orca', output }
    case 'loupist-aie.exe':
      return { cli: 'loupist-aie', output }
    default:
      throw new Error(`Unknown Windows CLI launcher filename: ${basename(output)}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repoRoot = resolve(import.meta.dirname, '../../../..')
  const crateRoot = join(repoRoot, 'native', 'windows-cli-launcher')
  const iconPath = join(repoRoot, 'resources', 'build', 'icon.ico')
  const { cli, output } = windowsCliLauncherTarget(crateRoot, readArg('--output'))
  for (const binName of [cli, 'orca-administrator-restart']) {
    compileWindowsRustExecutable({
      repoRoot,
      crateRoot,
      binName,
      label: binName === cli ? 'Windows CLI launcher' : 'Windows administrator restart launcher',
      fingerprintInputs: [
        join(repoRoot, 'src/shared/app-lifecycle/identity/aie-product.json'),
        join(repoRoot, 'config/windows-desktop-launcher.cjs'),
        join(crateRoot, 'src', 'administrator_status.rs'),
        join(crateRoot, 'src', 'administrator_restart.rs'),
        join(crateRoot, 'src', 'administrator_launcher.rs'),
        iconPath,
        join(repoRoot, 'config/scripts/native-build/windows/build-windows-cli-launcher.mjs')
      ],
      arch: readArg('--arch'),
      outputPath: binName === cli ? output : join(dirname(output), `${binName}.exe`),
      buildEnv: (version) => ({
        ORCA_LAUNCHER_VERSION: version,
        ORCA_LAUNCHER_ICON: iconPath,
        ORCA_LAUNCHER_FILENAME: `${binName}.exe`,
        LOUPIST_AIE_COMPILED_DESKTOP_CLI:
          binName === 'loupist-aie' && windowsDesktopLauncher(product).enabled ? '1' : '0'
      })
    })
  }
}
