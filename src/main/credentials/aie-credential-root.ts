import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { profileStateRoot } from '../bots/profile-state-root'

/** Credentials and any envelope migration must use the same per-profile directory. */
export function aieCredentialRoot(): string {
  const root = join(profileStateRoot(), 'credentials')
  const existing = lstatSync(root, { throwIfNoEntry: false })
  if (existing && !existing.isDirectory()) {
    throw new Error('Refusing a linked or invalid AIE credentials directory')
  }
  return root
}
