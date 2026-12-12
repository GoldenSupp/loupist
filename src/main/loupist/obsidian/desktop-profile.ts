import { lstat } from 'node:fs/promises'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { fileStatSignature } from '../../filesystem/file-stat-signature'
import { readIndexSnapshot } from '../../orca-profiles/profile-index-reader'
import { getOrcaProfileIndexPath } from '../../orca-profiles/profile-storage-paths'

async function copySignature(file: string) {
  try {
    const stats = await lstat(file, { bigint: true })
    if (!stats.isFile()) {
      throw new Error('Expected a regular profile index file')
    }
    return fileStatSignature(stats)
  } catch (error) {
    if (errnoCodeOrUnknown(error) === 'ENOENT') {
      return null
    }
    throw error
  }
}

async function localProfile(stateDirectory: string) {
  const path = getOrcaProfileIndexPath(stateDirectory)
  // Either copy can change while the other read is in flight. Retire an unstable grant without retry.
  const copies = [path, `${path}.bak`]
  const before = await Promise.all(copies.map(copySignature))
  const { index } = await readIndexSnapshot(path)
  const after = await Promise.all(copies.map(copySignature))
  if (before.some((signature, i) => signature !== after[i])) {
    return null
  }
  const rows = index?.profiles.filter((row) => row.id === index.activeProfileId)
  if (rows?.length !== 1 || rows[0].kind !== 'local' || rows[0].cloud) {
    return null
  }
  return { profileId: rows[0].id, profileCreatedAt: rows[0].createdAt }
}

export async function desktopProfile(
  initial: { tabId: string; stateDirectory: string },
  currentTab: () => boolean
) {
  const profile = await localProfile(initial.stateDirectory)
  if (!profile || !currentTab()) {
    return null
  }
  return {
    identity: () => (currentTab() ? { ...initial, ...profile } : null),
    async verifyProfile() {
      const live = await localProfile(initial.stateDirectory)
      return (
        live?.profileId === profile.profileId &&
        live.profileCreatedAt === profile.profileCreatedAt &&
        currentTab()
      )
    }
  }
}
