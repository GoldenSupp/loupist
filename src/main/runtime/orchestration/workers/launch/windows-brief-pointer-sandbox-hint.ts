import {
  resolvedTuiAgentArgsBypassPermissions,
  type AgentLaunchProfileSettings
} from '../../../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import { windowsSandboxCliEscalationRule } from '../../../../../shared/cli/windows-sandbox-cli-escalation'
import { buildWindowsDispatchBriefPointer } from '../../../../../shared/orchestration/workers/dispatch-brief-pointer'

export type WindowsDispatchBriefSandboxHint = 'windows-codex'

/** Emit the Windows CLI escalation hint only for Codex workers not running on Full access. */
export function resolveWindowsBriefPointerSandboxHint(args: {
  agent?: string | null
  settings?: AgentLaunchProfileSettings | null
}): WindowsDispatchBriefSandboxHint | undefined {
  if (args.agent !== 'codex') {
    return undefined
  }
  return resolvedTuiAgentArgsBypassPermissions('codex', args.settings, 'win32')
    ? undefined
    : 'windows-codex'
}

/** Build the single-line Windows brief pointer, optionally appending the reused Codex sandbox sentence. */
export function buildWindowsDispatchBriefPointerWithHint(
  dispatchId: string,
  cli: 'orca' | 'orca-dev' | 'orca-ide' | 'loupist' | 'loupist-dev' = 'loupist',
  sandboxHint?: WindowsDispatchBriefSandboxHint
): string {
  const base = buildWindowsDispatchBriefPointer(dispatchId, cli)
  return sandboxHint
    ? `${base} ${windowsSandboxCliEscalationRule(cli.endsWith('-dev') ? 'loupist-dev' : 'loupist', 'worker_done')}`
    : base
}
