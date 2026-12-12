import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import {
  createDefaultLocalOrcaProfile,
  ORCA_PROFILE_INDEX_SCHEMA_VERSION
} from '../../../shared/orca-profiles/orca-profiles'
import { getOrcaProfileIndexPath } from '../../orca-profiles/profile-storage-paths'
import { observeProfileIndex } from '../../orca-profiles/profile-index-reader'
import { desktopProfile } from './desktop-profile'

const barrier = vi.hoisted((): { backup?: string; afterRead?: () => Promise<void> } => ({}))

vi.mock(import('../../startup/mac-local-build'), async (original) => ({
  ...(await original()),
  macLocalBuild: true
}))

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof fs>()
  return {
    ...real,
    async readFile(path: string, encoding: 'utf8') {
      const bytes = await real.readFile(path, encoding)
      if (path === barrier.backup) {
        await barrier.afterRead?.()
      }
      return bytes
    }
  }
})

test.each(['primary', 'backup'])(
  'rejects verification if the %s changes during its paired read',
  async (copy) => {
    const stateDirectory = await fs.mkdtemp(join(tmpdir(), 'notes-profile-'))
    const primary = getOrcaProfileIndexPath(stateDirectory)
    const backup = `${primary}.bak`
    onTestFinished(async () => {
      delete barrier.backup
      delete barrier.afterRead
      observeProfileIndex()
      await fs.rm(stateDirectory, { recursive: true, force: true })
    })
    const row = createDefaultLocalOrcaProfile(1)
    const contents = (createdAt: number) =>
      JSON.stringify({
        schemaVersion: ORCA_PROFILE_INDEX_SCHEMA_VERSION,
        activeProfileId: row.id,
        profiles: [{ ...row, createdAt }]
      })
    await fs.writeFile(primary, contents(1))
    await fs.writeFile(backup, contents(1))
    observeProfileIndex(primary)
    const profile = await desktopProfile({ stateDirectory, tabId: 'owner' }, () => true)
    expect(await profile?.verifyProfile()).toBe(true)
    const replacement = join(stateDirectory, 'replacement')
    await fs.writeFile(replacement, contents(2))
    barrier.backup = backup
    barrier.afterRead = () => fs.rename(replacement, copy === 'primary' ? primary : backup)
    expect(await profile?.verifyProfile()).toBe(false)
  }
)
