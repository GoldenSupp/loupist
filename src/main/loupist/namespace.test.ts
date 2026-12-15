import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, realpath, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { test, expect } from 'vitest'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import { getDefaultCreateProjectParent } from '../runtime/repositories/default-create-project-parent'
import { createManagedCommandMatcher } from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { hostTerminalPolicyPath } from '../daemon/admission/host-terminal-policy'
import { profileFolder } from '../aie/profile-folders'

test('Loupist manages only its own hooks, terminal limits and project root', () => {
  const home = homedir()
  expect(getDefaultCreateProjectParent({})).toBe(join(home, 'loupist', 'projects'))
  expect(getSharedManagedScriptPath('codex-hook.sh')).toBe(
    join(home, '.loupist-desktop', 'agent-hooks', 'codex-hook.sh')
  )
  expect(hostTerminalPolicyPath(home, 'machine')).toContain(
    join(home, '.loupist-desktop', 'host-settings')
  )
  const matches = createManagedCommandMatcher('codex-hook.sh')
  expect(matches('/home/user/.orca/agent-hooks/codex-hook.sh')).toBe(false)
  expect(matches('/home/user/.loupist/agent-hooks/codex-hook.sh')).toBe(false)
  expect(matches('/home/user/.loupist-desktop/agent-hooks/codex-hook.sh')).toBe(true)
})
test('profile migration keeps database sidecars together and never merges two stores', async () => {
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'loupist-profile-')))
  try {
    const old = join(profile, 'aie')
    await mkdir(old)
    await writeFile(join(old, 'knowledge-v1.sqlite-wal'), 'old')
    const target = await profileFolder(profile, 'loupist')
    expect(target).toBe(join(profile, 'loupist'))
    await mkdir(old)
    await writeFile(join(old, 'knowledge-v1.sqlite-wal'), 'other')
    await profileFolder(profile, 'loupist')
    expect(await readFile(join(target, 'knowledge-v1.sqlite-wal'), 'utf8')).toBe('old')
    expect(await readFile(join(old, 'knowledge-v1.sqlite-wal'), 'utf8')).toBe('other')
    expect(await profileFolder(profile, 'loupist-asset-cache')).toBe(
      join(profile, 'loupist-asset-cache')
    )
  } finally {
    await rm(profile, { recursive: true, force: true })
  }
})
