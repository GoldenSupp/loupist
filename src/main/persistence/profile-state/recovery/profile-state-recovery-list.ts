import {
  ProfileStateRecoveryCommandError,
  type ProfileStateExportsResult
} from '../../../../shared/orca-profiles/profile-state-recovery-command'
import { getActiveProfileStateLocationAsync } from '../offline-access/profile-state-active-location'
import { profileStateJsonExportPathsAsync } from '../legacy-json/profile-state-export-path'
import { profileStateDatabaseBackupsAsync } from '../backup/profile-state-backup-path'

export async function getProfileStateExports(
  userDataPath: string,
  profileId?: string
): Promise<ProfileStateExportsResult> {
  const location = await getActiveProfileStateLocationAsync(userDataPath, profileId)
  if (!location) {
    throw new ProfileStateRecoveryCommandError(
      'runtime_error',
      'No active profile is available for recovery.'
    )
  }
  return {
    ...location,
    exportPaths: await profileStateJsonExportPathsAsync(location.dataFile),
    backups: await profileStateDatabaseBackupsAsync(location.databaseFile)
  }
}
