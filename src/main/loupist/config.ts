import { basename, dirname, join } from 'node:path'
import { access } from 'node:fs/promises'

export const workspaceConfigs = ['loupist.yaml', 'orca.yaml'] as const
export async function workspaceConfig(root: string) {
  const file = join(root, workspaceConfigs[0])
  try {
    await access(file)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return join(root, workspaceConfigs[1])
    }
  }
  return file
}
export function keybindingsPath(home: string) {
  return join(home, '.loupist', 'keybindings.json')
}
export function legacyKeybindings(path: string) {
  const root = dirname(path)
  if (basename(root) === '.loupist' && basename(path) === 'keybindings.json') {
    return join(dirname(root), '.orca', 'keybindings.json')
  }
  return undefined
}

export function existingConfig(root: string, exists: (file: string) => boolean) {
  return workspaceConfigs.map((file) => join(root, file)).find(exists)
}
