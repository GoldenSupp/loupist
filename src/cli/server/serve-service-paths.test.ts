import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect } from 'vitest'
import { resolveServiceCommand } from '../runtime/app-launch/serve-app-launcher'
import { renderServeService } from '../runtime/serve/supervision/serve-service-unit'
import { installServeService, readServeServiceStatus, uninstallServeService } from './serve-service'

test.skipIf(process.platform === 'win32')(
  'service launchers and units are isolated even when Orca is on PATH',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'loupist-service-'))
    try {
      const command = join(root, 'loupist')
      for (const name of ['loupist', 'orca', 'orca-ide']) {
        writeFileSync(join(root, name), '', { mode: 0o755 })
      }
      for (const platform of ['darwin', 'linux'] as const) {
        const deps = {
          platform,
          env: { PATH: root },
          homeDir: root,
          uid: 0,
          run: async () => {
            throw new Error('touched manager')
          }
        }
        expect(resolveServiceCommand(null, deps)).toBe(command)
        expect(() => resolveServiceCommand(join(root, 'orca'), deps)).toThrow()
        const spec = renderServeService({
          platform,
          homeDir: root,
          systemdUnitDir: root,
          command,
          path: root,
          userDataPath: root,
          defaultUserDataPath: root
        })
        expect(spec.name).toBe(
          platform === 'linux' ? 'loupist-serve.service' : 'ai.loupist.desktop.serve'
        )
        expect(spec.content).toContain(command)
        expect(spec.content).not.toContain('orca-serve')
        await expect(installServeService({ command: null, dryRun: false }, deps)).rejects.toThrow(
          'does not support'
        )
        await expect(readServeServiceStatus(deps)).rejects.toThrow('does not support')
        await expect(uninstallServeService(deps)).rejects.toThrow('does not support')
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
)
