import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { removeTreeSync } from '../../../shared/file-write/windows-transient-lock-removal'
import { CliInstaller } from '../cli-installer'

class FixtureInstaller extends CliInstaller {
  inspect = this.probePathConfiguration
  addEntry = this.ensureWindowsPathEntry
  removeEntry = this.removeWindowsPathEntry
}

describe('Windows CLI PATH registration with quoted entries', () => {
  it('recognizes, avoids duplicating, and removes quoted user PATH entries', async () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-cli-path-'))
    try {
      const localAppData = join(root, 'John Smith', 'Local')
      const resourcesPath = join(localAppData, 'Programs', 'orca', 'resources')
      const binDir = join(resourcesPath, 'bin')
      mkdirSync(binDir, { recursive: true })
      writeFileSync(join(binDir, 'orca.exe'), 'stub')

      let registryPath = `"%LOCALAPPDATA%\\Programs\\orca\\resources\\bin\\";C:\\Tools`
      const written: string[] = []
      let reads = 0
      const installer = new FixtureInstaller({
        platform: 'win32',
        isPackaged: true,
        resourcesPath,
        userDataPath: join(root, 'userData'),
        execPath: join(root, 'Orca.exe'),
        appPath: root,
        homePath: root,
        localAppDataPath: localAppData,
        userPathReader: async () => {
          reads++
          return { state: 'success', value: registryPath, expandable: true }
        },
        userPathWriter: async (next) => {
          written.push(next)
          registryPath = next
        },
        userPathCacheInvalidator: () => {},
        windowsEnvironment: { LOCALAPPDATA: localAppData }
      })

      const unavailable = {
        state: 'unsupported',
        supported: false,
        unsupportedReason: 'launch_mode_unavailable',
        pathConfigured: false
      }
      expect(await installer.getStatus()).toMatchObject(unavailable)
      expect(await installer.install()).toMatchObject(unavailable)
      expect(await installer.remove()).toMatchObject(unavailable)
      expect(reads).toBe(0)
      expect(written).toEqual([])

      expect(await installer.inspect(binDir)).toEqual({ configured: true, detail: null })
      await installer.addEntry(binDir)
      expect(written).toEqual([])

      registryPath = `"${binDir}";"C:\\Program Files\\Tools"`
      await installer.removeEntry(binDir)
      expect(written).toEqual(['"C:\\Program Files\\Tools"'])
    } finally {
      removeTreeSync(root)
    }
  })
})
