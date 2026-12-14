import type { lstatSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  checkAieDirectory,
  checkAieDirectorySync
} from '../../shared/app-lifecycle/identity/aie-profile'
import { profileStateRoot } from '../bots/profile-state-root'
import { inCredentialFileOrder } from './credential-file-io'

const label = 'Loupist credentials directory'

// Pure path construction for queue keys. Check the directory inside the queue before using it.
export function credentialRootPath(): string {
  return join(profileStateRoot(), 'credentials')
}

export async function aieCredentialRoot(): Promise<string> {
  const root = credentialRootPath()
  await checkCredentialDirectory(root)
  return root
}

export async function checkCredentialDirectory(root: string): Promise<void> {
  await checkAieDirectory(dirname(root))
  await checkAieDirectory(root, label)
}

export async function checkAieCredentialPath(path: string): Promise<void> {
  const root = await aieCredentialRoot()
  const child = relative(root, path)
  if (
    root !== credentialRootPath() ||
    !isAbsolute(path) ||
    path !== resolve(path) ||
    !child ||
    child === '..' ||
    child.startsWith(`..${sep}`) ||
    isAbsolute(child)
  ) {
    throw new Error('Refusing a credential path outside the active Loupist profile')
  }
  let directory = root
  for (const part of child.split(sep).slice(0, -1)) {
    directory = join(directory, part)
    await checkAieDirectory(directory, label)
  }
}

export function checkCredentialDirectorySync(root: string, inspect: typeof lstatSync): void {
  checkAieDirectorySync(dirname(root), inspect)
  checkAieDirectorySync(root, inspect, label)
}

export function inAieCredentialOrder<T>(key: string, run: () => Promise<T>): Promise<T> {
  return inCredentialFileOrder(key, async () => {
    await checkAieCredentialPath(key)
    return run()
  })
}
