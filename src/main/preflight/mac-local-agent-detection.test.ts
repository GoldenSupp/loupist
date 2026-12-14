import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { detectInstalledAgentsWithShellPathHydration } from './installed-agent-detection'
import {
  _resetHydrateShellPathCache,
  hydrateShellPath
} from '../startup/shell-environment/hydrate-shell-path'

const mode = vi.hoisted(() => ({ qa: false }))
vi.mock(import('../startup/mac-local-build'), async (original) => ({
  ...(await original()),
  macLocalBuild: true,
  isolatedDesktop: true,
  get macLocalQa() {
    return mode.qa
  }
}))

it.skipIf(process.platform === 'win32')(
  'consults the login shell for agents only outside offline QA',
  async () => {
    const home = mkdtempSync(join(tmpdir(), 'agent-detection-'))
    try {
      vi.stubEnv('HOME', home)
      vi.stubEnv('SHELL', join(home, 'shell'))
      vi.stubEnv('PATH', '/usr/bin:/bin')
      writeFileSync(
        join(home, 'shell'),
        '#!/bin/sh\nprintf "__ORCA_SHELL_PATH__%s__ORCA_SHELL_PATH__" "$HOME"\n',
        { mode: 0o700 }
      )
      for (const name of ['pi', 'opencode', 'agy']) {
        writeFileSync(join(home, name), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
      }
      mode.qa = true
      expect(await hydrateShellPath()).toMatchObject({ ok: false, failureReason: 'no_shell' })
      mode.qa = false
      _resetHydrateShellPathCache()
      expect(await detectInstalledAgentsWithShellPathHydration()).toEqual(
        expect.arrayContaining(['pi', 'opencode', 'antigravity'])
      )
      expect(process.env.PATH?.split(':')[0]).toBe(home)
    } finally {
      mode.qa = false
      _resetHydrateShellPathCache()
      vi.unstubAllEnvs()
      rmSync(home, { recursive: true, force: true })
    }
  }
)
