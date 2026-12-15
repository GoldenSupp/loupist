import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resolveClaudeAgentTeamsShimBin } from './claude-agent-teams-shim-env'

it('never sends a team token through a neighboring installation when the profile CLI is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'team-profile-'))
  const ext = process.platform === 'win32' ? '.cmd' : ''
  const own = join(root, `loupist-dev${ext}`)
  const other = join(root, `orca-dev${ext}`)
  try {
    writeFileSync(other, '', { mode: 0o700 })
    expect(resolveClaudeAgentTeamsShimBin({ PATH: root })).toBeNull()
    writeFileSync(own, '', { mode: 0o700 })
    expect(resolveClaudeAgentTeamsShimBin({ PATH: root })).toBe(own)
    expect(
      resolveClaudeAgentTeamsShimBin({
        PATH: root,
        LOUPIST_CLI_COMMAND: join(root, 'missing'),
        ORCA_AGENT_TEAMS_TEAM_ID: 'old-team',
        ORCA_AGENT_TEAMS_SHIM_BIN: other
      })
    ).toBeNull()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
