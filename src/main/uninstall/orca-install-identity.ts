import { access, readFile } from 'node:fs/promises'
import { posix, win32 } from 'node:path'
import type { OrcaUninstallInstallKind } from '../../shared/uninstall/orca-uninstall-types'

export type OrcaInstallIdentity = {
  installKind: OrcaUninstallInstallKind
  appPath: string | null
  removeAppCommand: string | null
  /** Another verified build that uses the same scripts. */
  otherOrcaBuildName: string | null
}

export type OrcaInstallIdentityInput = {
  platform: NodeJS.Platform
  isPackaged: boolean
  /** The running Loupist executable (Electron's `exe` path). */
  exePath: string
  homeDir: string
  env: NodeJS.ProcessEnv
  linuxPackageType: 'deb' | 'rpm' | null
  windowsStore?: boolean
  exists?: (path: string) => Promise<boolean>
  readText?: (path: string) => Promise<string | null>
  listDir?: (path: string) => Promise<string[]>
}

export async function resolveOrcaInstallIdentity(
  input: OrcaInstallIdentityInput
): Promise<OrcaInstallIdentity> {
  const unknown: OrcaInstallIdentity = {
    installKind: 'unknown',
    appPath: null,
    removeAppCommand: null,
    otherOrcaBuildName: null
  }
  if (!input.isPackaged) {
    return unknown
  }
  const exists =
    input.exists ??
    (async (path: string) =>
      access(path).then(
        () => true,
        () => false
      ))
  const read = input.readText ?? (async (path: string) => readFile(path, 'utf8').catch(() => null))
  if (input.platform === 'darwin') {
    const macOS = posix.dirname(input.exePath)
    const bundle = posix.dirname(posix.dirname(macOS))
    if (
      !posix.isAbsolute(bundle) ||
      !bundle.endsWith('.app') ||
      input.exePath !== posix.join(bundle, 'Contents', 'MacOS', 'Loupist')
    ) {
      return unknown
    }
    const plist = await read(posix.join(bundle, 'Contents', 'Info.plist'))
    if (
      plist &&
      /<key>CFBundleIdentifier<\/key>\s*<string>ai\.loupist\.desktop(?:\.local)?<\/string>/.test(
        plist
      ) &&
      /<key>CFBundleExecutable<\/key>\s*<string>Loupist<\/string>/.test(plist)
    ) {
      return { ...unknown, installKind: 'mac-app', appPath: bundle }
    }
  }
  if (input.platform === 'win32' && win32.basename(input.exePath).toLowerCase() === 'loupist.exe') {
    const dir = win32.dirname(input.exePath)
    if (input.windowsStore) {
      return { ...unknown, installKind: 'windows-store', appPath: dir }
    }
    const metadata = await read(win32.join(dir, 'resources', 'app.asar', 'package.json'))
    try {
      const pkg = JSON.parse(metadata ?? 'null')
      if (
        pkg?.name === 'loupist' &&
        pkg.productName === 'Loupist' &&
        (await exists(win32.join(dir, 'Uninstall Loupist.exe')))
      ) {
        return { ...unknown, installKind: 'windows-installer', appPath: dir }
      }
    } catch {
      return unknown
    }
  }
  return unknown
}
