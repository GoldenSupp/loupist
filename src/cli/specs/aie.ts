import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

function spec(path: string, summary: string, flags: string[], destructive = false): CommandSpec {
  const values = ['workspace', 'session', ...flags]
  return {
    path: path.split(' '),
    summary,
    usage: `loupist ${path} --workspace <id> --session <id> --json ${
      path === 'execution run show'
        ? '(--request-id <id> | --run <id>)'
        : flags.map((flag) => `--${flag} <value>`).join(' ')
    }`,
    allowedFlags: [...CLI_GLOBAL_FLAGS, ...values],
    valueFlags: values,
    destructive
  }
}

function investment(
  path: string,
  summary: string,
  positional?: string,
  write = false
): CommandSpec {
  const workspace = path.startsWith('watchlist')
  const values = [
    ...(positional ? [positional] : []),
    ...(workspace ? ['workspace'] : []),
    ...(write ? ['expected-revision'] : [])
  ]
  return {
    path: path.split(' '),
    summary,
    usage: [
      'loupist',
      path,
      positional && `<${positional}>`,
      workspace && '[--workspace <id>]',
      write && '[--expected-revision <number>]',
      '[--json]'
    ]
      .filter(Boolean)
      .join(' '),
    positionalArgs: positional ? [positional] : [],
    allowedFlags: [...CLI_GLOBAL_FLAGS, ...values],
    valueFlags: values,
    destructive: write
  }
}

export const AIE_COMMAND_SPECS = [
  investment('asset search', 'Search the offline OpenFIGI catalog.', 'query'),
  investment('watchlist list', 'Read this workspace’s saved list and revision.'),
  investment('watchlist add', 'Add a listing FIGI or a manual name.', 'name', true),
  investment('watchlist remove', 'Remove one entry by row ID.', 'id', true),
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
