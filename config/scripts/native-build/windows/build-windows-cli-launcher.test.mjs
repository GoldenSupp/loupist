import { basename, join } from 'node:path'
import { expect, it } from 'vitest'
import { getBundledLauncherPath } from '../../../../src/main/cli/packaged-assets/bundled-cli-launcher-path.ts'
import { windowsDesktopLauncher } from '../../../windows-desktop-launcher.cjs'
import { windowsCliLauncherTarget } from './build-windows-cli-launcher.mjs'

it('keeps the desktop launcher distinct from the server executable that reads adjacent config', () => {
  const crate = join('native', 'windows-cli-launcher')
  const desktop = windowsCliLauncherTarget(crate)
  expect(desktop).toEqual({ cli: 'loupist-aie', output: join(crate, '.build', 'loupist-aie.exe') })
  const { files } = windowsDesktopLauncher({})
  const native = files.find((file) => file.to.endsWith('.exe'))
  expect(native.from).toBe(desktop.output.replaceAll('\\', '/'))
  expect(join('resources', native.to)).toBe(getBundledLauncherPath('win32', 'resources'))
  expect(getBundledLauncherPath('win32', 'resources')).toBe(
    join('resources', 'bin', basename(desktop.output))
  )

  const server = join('.build', 'windows-cli-launcher', 'arm64', 'orca.exe')
  expect(windowsCliLauncherTarget(crate, server)).toEqual({ cli: 'orca', output: server })
  expect(() => windowsCliLauncherTarget(crate, join(crate, 'other.exe'))).toThrow()
})

it('keeps forwarded batch arguments out of disabled desktop packages', () => {
  for (const partial of [{}, { nativeLaunchEnabled: true }, { globalCliEnabled: true }]) {
    const { enabled, files } = windowsDesktopLauncher(partial)
    expect(enabled).toBe(false)
    expect(files).toContainEqual({
      from: 'resources/win32/bin/loupist-aie-disabled.cmd',
      to: 'bin/loupist-aie.cmd'
    })
  }
  const allowed = windowsDesktopLauncher({ nativeLaunchEnabled: true, globalCliEnabled: true })
  expect(allowed.enabled).toBe(true)
  expect(allowed.files).toContainEqual({
    from: 'resources/win32/bin/loupist-aie.cmd',
    to: 'bin/loupist-aie.cmd'
  })
})
