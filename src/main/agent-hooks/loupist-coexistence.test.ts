import { expect, test } from 'vitest'
import { isRetiredCodexHookCommand } from '../codex/hooks/reconciliation/codex-hook-retired-commands'
import { stripLegacyManagedProfileBlock } from '../codex/hooks/reconciliation/codex-hook-legacy-cleanup'
import { isJcodeManagedCommand } from '../jcode/hook-settings'
import { removeManagedKimiHooks } from '../kimi/kimi-hook-config-toml'
import { removeManagedDshPatch } from '../dsh/dsh-home-patch'
import { getRemotePluginPath, isManagedPlugin } from '../amp/managed-plugin-install-status'
import { getKiroRemoteStandaloneHooksFilePath } from '../kiro/standalone-hook-settings'

test('cleanup leaves Orca commands and profile blocks intact', () => {
  for (const root of ['C:/Users/a/.orca/agent-hooks', String.raw`C:\Users\a\.orca\agent-hooks`]) {
    expect(isRetiredCodexHookCommand(`${root}/codex-hook.cmd`)).toBe(false)
    expect(isJcodeManagedCommand(`${root}/jcode-hook.cmd`)).toBe(false)
  }
  expect(isRetiredCodexHookCommand('/bin/sh "/home/a/.orca/agent-hooks/codex-hook.sh"')).toBe(false)
  const profile = '# BEGIN ORCA AGENT STATUS HOOKS\n[hooks]\n# END ORCA AGENT STATUS HOOKS\n'
  expect(stripLegacyManagedProfileBlock(profile)).toBe(profile)
  const block = (name: string) =>
    `# >>> orca-managed-${name}-hooks (managed by Orca; do not edit) >>>\n# retained\n# <<< orca-managed-${name}-hooks <<<\n`
  expect(removeManagedKimiHooks(block('kimi'), () => false).text).toBe(block('kimi'))
  expect(removeManagedDshPatch(block('dsh')).text).toBe(block('dsh'))
})
test('shared plugin directories keep separate ownership', () => {
  expect(isManagedPlugin('// Managed by Orca. Do not edit; changes may be overwritten.')).toBe(
    false
  )
  expect(getRemotePluginPath('/u')).toBe('/u/.config/amp/plugins/loupist-agent-status.ts')
  expect(getKiroRemoteStandaloneHooksFilePath('/u')).toBe(
    '/u/.kiro/hooks/loupist-agent-status.json'
  )
})
