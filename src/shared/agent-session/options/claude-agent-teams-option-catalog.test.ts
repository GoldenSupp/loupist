import { expect, it } from 'vitest'
import { resolveAgentLaunchCommand } from '../../agent-launch/startup/tui-agent-launch-command'

it('passes a model picked for claude-agent-teams to its launch args', () => {
  const resolved = resolveAgentLaunchCommand({
    agent: 'claude-agent-teams',
    cmdOverrides: {},
    platform: 'darwin',
    shell: 'posix',
    sessionOptions: { model: 'claude-opus-4-6', effort: 'high' }
  })
  expect(resolved).toMatchObject({
    ok: true,
    command: "loupist claude-teams '--model' 'claude-opus-4-6' '--effort' 'high'"
  })
})
