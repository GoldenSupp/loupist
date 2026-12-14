import { isolatedDesktop, macLocalBuild } from './mac-local-build'

export function strictLocalProfile(): boolean {
  return isolatedDesktop || macLocalBuild
}
