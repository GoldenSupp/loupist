import { app } from 'electron'
import { withholdSafeStorage } from '../host/safe-storage-availability'
import { checkMacLocalProfile } from './profile-startup/mac-local-admission'
import { macLocalBuild } from './mac-local-build'
import { assertAieNativeLaunch } from '../../shared/app-lifecycle/launch/aie-native-launch'

if (macLocalBuild) {
  checkMacLocalProfile(app)
  if (process.env.ORCA_BACKGROUND_LAUNCH === '1') {
    withholdSafeStorage('Local Mac background testing')
  }
} else {
  assertAieNativeLaunch()
}
