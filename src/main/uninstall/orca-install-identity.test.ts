import { expect, test } from 'vitest'
import { resolveOrcaInstallIdentity } from './orca-install-identity'

const input = {
  homeDir: '/tmp/home',
  isPackaged: true,
  env: {},
  linuxPackageType: null,
  exists: async (path: string) => path === '/opt/homebrew/Caskroom/orca'
}
test('only the running Loupist bundle identifies the app beside an Orca cask', async () => {
  for (const name of ['Loupist', 'Renamed']) {
    const appPath = `/Applications/${name}.app`
    const exePath = `${appPath}/Contents/MacOS/Loupist`
    const options = { ...input, platform: 'darwin' as const, exePath }
    expect(
      await resolveOrcaInstallIdentity({ ...options, readText: async () => null })
    ).toMatchObject({ installKind: 'unknown', removeAppCommand: null })
    expect(
      await resolveOrcaInstallIdentity({
        ...options,
        readText: async (path) =>
          path === `${appPath}/Contents/Info.plist`
            ? '<key>CFBundleIdentifier</key><string>ai.loupist.desktop</string><key>CFBundleExecutable</key><string>Loupist</string>'
            : null
      })
    ).toMatchObject({ installKind: 'mac-app', appPath, removeAppCommand: null })
  }
  expect(
    await resolveOrcaInstallIdentity({
      ...input,
      platform: 'linux',
      linuxPackageType: 'deb',
      exePath: '/opt/Loupist/loupist'
    })
  ).toMatchObject({ installKind: 'unknown', removeAppCommand: null })
})
test('a Store app and portable copy never use NSIS detection by filename alone', async () => {
  const options = {
    ...input,
    platform: 'win32' as const,
    exePath: 'C:\\Apps\\Loupist.exe',
    readText: async () => null,
    exists: async () => true
  }
  expect((await resolveOrcaInstallIdentity(options)).installKind).toBe('unknown')
  expect((await resolveOrcaInstallIdentity({ ...options, windowsStore: true })).installKind).toBe(
    'windows-store'
  )
})
