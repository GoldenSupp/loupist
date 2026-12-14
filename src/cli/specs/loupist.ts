import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

function command(
  path: string,
  values: string[] = [],
  position?: string,
  input = false
): CommandSpec {
  const flags = ['workspace', 'request-id', ...values, ...(position ? [position] : [])]
  const verb = path.split(' ').at(-1)!
  return {
    path: path.split(' '),
    summary: `${path} in the selected workspace.`,
    usage: [
      'loupist',
      path,
      position && `<${position}>`,
      input && '--stdin',
      ...values.map((name) => `[--${name} <value>]`),
      '[--workspace <id>] [--request-id <id>] [--json]'
    ]
      .filter(Boolean)
      .join(' '),
    positionalArgs: position ? [position] : [],
    valueFlags: flags,
    allowedFlags: [
      ...CLI_GLOBAL_FLAGS,
      ...flags,
      ...(input ? ['stdin'] : []),
      ...(path === 'portfolio list' ? ['pending'] : [])
    ],
    destructive: ['apply', 'discard', 'disconnect', 'withdraw', 'cancel', 'configure'].includes(
      verb
    )
  }
}
function engine(view: string, verbs: string[]) {
  return verbs.flatMap((verb) =>
    [`knowledge ${view}`, view].map((prefix) =>
      command(
        `${prefix} ${verb}`,
        verb === 'configure'
          ? ['agent', 'model']
          : ['propose', 'withdraw', 'apply'].includes(verb)
            ? ['expected-revision']
            : [],
        ['show', 'apply', 'withdraw', 'discard', 'cancel'].includes(verb) ? 'ref' : undefined,
        ['propose', 'extract'].includes(verb)
      )
    )
  )
}
const shared = ['list', 'show', 'history', 'propose', 'apply', 'discard', 'withdraw']
export const workspaceCommands = [
  command('portfolio list', ['book']),
  ...['propose', 'ingest', 'stream'].map((action) =>
    command(`portfolio ${action}`, [], undefined, true)
  ),
  command('portfolio apply', ['expected-revision'], 'proposal-id'),
  command('portfolio discard', [], 'proposal-id'),
  command('portfolio undo', ['book', 'expected-revision']),
  command('knowledge sources'),
  command('knowledge connect', ['preset']),
  command('knowledge disconnect', ['source']),
  command('knowledge browse', ['source', 'cursor']),
  command('knowledge search', ['source', 'cursor'], 'query'),
  ...['read', 'cite'].map((action) =>
    command(`knowledge ${action}`, ['source', 'lines', 'revision'], 'ref')
  ),
  ...engine('world', [...shared, 'graph', 'models', 'configure', 'extract', 'status', 'cancel']),
  ...engine('lens', [...shared, 'evaluate'])
]
