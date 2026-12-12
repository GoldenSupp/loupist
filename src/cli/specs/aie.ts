import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

function spec(path: string, summary: string, flags: string[], destructive = false): CommandSpec {
  const values = ['workspace', 'session', ...flags]
  return {
    path: path.split(' '),
    summary,
    usage:
      'orca ' +
      path +
      ' --workspace <id> --session <id> --json ' +
      (path === 'execution run show'
        ? '(--request-id <id> | --run <id>)'
        : flags.map((flag) => '--' + flag + ' <value>').join(' ')),
    allowedFlags: [...CLI_GLOBAL_FLAGS, ...values],
    valueFlags: values,
    destructive
  }
}

export const AIE_COMMAND_SPECS = [
  spec(
    'execution agent call',
    'Send one request to an existing chat. Read JSON from stdin.',
    ['request-id', 'mode'],
    true
  ),
  spec('execution run show', 'Look up a receipt by request or run ID.', ['request-id', 'run']),
  spec('execution run wait', 'Wait up to 60 seconds for a recorded turn.', ['run', 'timeout']),
  spec('execution run results', 'Read a verified typed answer.', ['run']),
  spec(
    'execution run claim',
    'Claim a verified answer once using its original request ID.',
    ['run', 'request-id'],
    true
  ),
  spec(
    'execution run cancel',
    'Stop a verified running turn using a new request ID.',
    ['run', 'request-id', 'revision'],
    true
  )
]
