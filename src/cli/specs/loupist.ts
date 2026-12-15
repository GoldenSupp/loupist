import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

const portfolioHelp: Record<string, string> = {
  list: 'List portfolios and revisions in this profile, including deleted books available for undo.',
  create: 'Create a profile portfolio with --book <id> and --mode live or paper.',
  rename: 'Change the display name. The book ID and history are preserved.',
  delete: 'Remove a portfolio from the active list. Undo restores its positions.',
  undo: 'Revert the latest change to this portfolio and retain the commit history.',
  history: 'List changes for --book <id>, newest first.',
  summary: 'Show position counts and reported valuations and P&L by unit and currency.',
  propose: 'Save a workspace draft for later application.',
  apply: 'Commit a pending draft at its expected revision.',
  discard: 'Discard a pending draft.',
  ingest:
    'Commit one JSON snapshot or delta immediately. A complete snapshot replaces all positions.',
  stream:
    'Commit NDJSON frames from stdin until EOF or a sequence gap. Read each receipt before continuing.'
}

function summary(path: string, verb: string) {
  if (path.startsWith('portfolio ')) {
    return portfolioHelp[verb]
  }
  if (path === 'knowledge ingest') {
    return 'Save eligible CSV or JSON findings to World. Price series create a separate chart.'
  }
  if (verb === 'propose') {
    return 'Save a verified entry directly with its supporting passage.'
  }
  if (verb === 'withdraw') {
    return 'Retract a saved revision and retain its history.'
  }
  if (path === 'knowledge disconnect') {
    return 'Folder removal is desktop-only. Use Disconnect in Knowledge Sources.'
  }
  return path.startsWith('knowledge ')
    ? 'Browse, search, read and cite World or connected Markdown folders. Folder changes require desktop approval. MCP servers use native tools and settings.'
    : `${path} in the selected workspace.`
}

function command(
  path: string,
  values: string[] = [],
  position?: string,
  input = false
): CommandSpec {
  const program = path.includes(' program ')
  const flags = [
    'workspace',
    ...(program ? [] : ['request-id']),
    ...values,
    ...(position ? [position] : [])
  ]
  const verb = path.split(' ').at(-1)!
  return {
    path: path.split(' '),
    summary: summary(path, verb),
    usage: [
      'loupist',
      path,
      position && `<${position}>`,
      input && '--stdin',
      ...values.map((name) => `[--${name} <value>]`),
      program ? '[--workspace <id>] [--json]' : '[--workspace <id>] [--request-id <id>] [--json]'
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
    destructive: [
      'apply',
      'discard',
      'disconnect',
      'withdraw',
      'cancel',
      'configure',
      'delete',
      'undo',
      'ingest',
      'stream',
      'rename',
      'propose'
    ].includes(verb)
  }
}
const worldPageFlags = ['cursor', 'limit', 'generation', 'as-of', 'valid-at']
const worldGraphFlags = ['from', 'to', 'hops', 'community', ...worldPageFlags]

function engine(view: string, verbs: string[]) {
  const flags: Record<string, string[]> = {
    graph: ['mode', 'query', ...worldGraphFlags],
    search: worldPageFlags,
    paths: worldGraphFlags,
    compare: worldGraphFlags,
    configure: ['agent', 'model'],
    propose: ['expected-revision'],
    withdraw: ['expected-revision'],
    apply: ['expected-revision']
  }
  return verbs.flatMap((verb) =>
    [`knowledge ${view}`, view].map((prefix) =>
      command(
        `${prefix} ${verb}`,
        flags[verb] ?? [],
        verb === 'search'
          ? 'query'
          : ['show', 'apply', 'withdraw', 'discard', 'cancel'].includes(verb)
            ? 'ref'
            : undefined,
        ['propose', 'extract'].includes(verb)
      )
    )
  )
}
const shared = ['list', 'show', 'history', 'propose', 'apply', 'discard', 'withdraw']
function programCommands(group: string) {
  const values = ['name', 'command', 'args', 'kind', 'mode', 'cwd', 'schedule']
  return ['list', 'show', 'register', 'edit', 'logs', 'remove'].map((action) => {
    const write = action === 'register' || action === 'edit'
    const spec = command(
      `${group} program ${action}`,
      [
        ...(write ? values : []),
        ...(['edit', 'remove'].includes(action) ? ['expected-revision'] : [])
      ],
      ['list', 'register'].includes(action) ? undefined : 'id'
    )
    return {
      ...spec,
      destructive: action === 'remove' || action === 'edit',
      summary:
        action === 'edit' || action === 'remove'
          ? `Requires --expected-revision from show. Stops any active process before ${action === 'edit' ? 'saving the edit' : 'removing the program'}.`
          : write
            ? 'Save a stopped local program. Review and start it in Automations. Indirect commands require separate approval.'
            : spec.summary,
      notes: write
        ? [
            'Use --name and --command with --args as a JSON array. --kind daemon (default) or scheduled with --schedule "*/5 * * * *" or 5m. --cwd defaults to the workspace. --mode paper, live, data or research is a label only.'
          ]
        : []
    }
  })
}
export const workspaceCommands = [
  ...programCommands('automations'),
  ...programCommands('automation'),
  command('portfolio list', ['book']),
  command('portfolio create', ['book', 'name', 'mode']),
  command('portfolio rename', ['book', 'name', 'expected-revision']),
  command('portfolio delete', ['book', 'expected-revision']),
  command('portfolio history', ['book', 'limit', 'before-revision']),
  command('portfolio summary', ['book']),
  ...['propose', 'ingest', 'stream'].map((action) =>
    command(`portfolio ${action}`, [], undefined, true)
  ),
  command('portfolio apply', ['expected-revision'], 'proposal-id'),
  command('portfolio discard', [], 'proposal-id'),
  command('portfolio undo', ['book', 'expected-revision']),
  command('knowledge sources'),
  command('knowledge ingest', [], undefined, true),
  command('knowledge connect', ['preset']),
  command('knowledge disconnect', ['source']),
  command('knowledge browse', ['source', 'cursor']),
  command('knowledge search', ['source', 'cursor'], 'query'),
  ...['read', 'cite'].map((action) =>
    command(`knowledge ${action}`, ['source', 'lines', 'revision'], 'ref')
  ),
  ...engine('world', [
    ...shared,
    'graph',
    'search',
    'paths',
    'compare',
    'models',
    'configure',
    'extract',
    'status',
    'cancel'
  ]),
  ...engine('lens', [...shared, 'evaluate'])
]
