import {
  ProfileStateRecoveryCommandError,
  type ProfileStateExportsResult
} from '../../../../shared/orca-profiles/profile-state-recovery-command'
import { getActiveProfileStateLocation } from '../offline-access/profile-state-active-location'
import { profileStateJsonExportPaths } from '../legacy-json/profile-state-export-path'
import { profileStateDatabaseBackups } from '../backup/profile-state-backup-path'

export function getProfileStateExports(
  userDataPath: string,
  profileId?: string
): ProfileStateExportsResult {
  const location = getActiveProfileStateLocation(userDataPath, profileId)
  if (location === undefined) {
    throw new ProfileStateRecoveryCommandError(
      'runtime_error',
      'No active profile is available for recovery.'
    )
  }
  return {
    profileId: location.profileId,
    dataFile: location.dataFile,
    databaseFile: location.databaseFile,
    exportPaths: profileStateJsonExportPaths(location.dataFile),
    backups: profileStateDatabaseBackups(location.databaseFile)
  }
}
