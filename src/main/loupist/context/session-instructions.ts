import { createHash } from 'node:crypto'

const recordKnowledge =
  'Read `loupist skills get loupist-research` before saving verified findings. Use `loupist world propose --stdin` for a sourced link between two distinct named entities. Keep figures, dates and units out of graph labels. Use `loupist knowledge ingest --stdin` for original structured data. Use Lens only for user-defined conditions. For Lens select the signed decimal alone, excluding the unit. After a confirmed save, tell the user in one line what you saved and where.'

const knowledgeOff =
  'Knowledge is now OFF for this chat. For requests to retrieve or save knowledge, explain that the user can enable it here. Do not call tools to check its status, read it or write to it.'

function cliInstructions(knowledgeEnabled: boolean, bot: boolean): string[] {
  const links = [
    'chart/<encoded-id>[/<selection-uuid>]',
    'watchlist/<row-uuid>',
    'portfolio/<book-id>',
    ...(knowledgeEnabled ? ['world/graph', 'world/<entity-id>', 'lens/<idea-id>'] : []),
    'automations/<id>',
    'mcp/<server-uuid>',
    ...(bot ? [] : ['programs/<uuid>'])
  ]
  return [
    'Use the local `loupist` CLI in this workspace. Read the relevant guide first with `loupist skills get <name>` in plain text. Use `--json` for workspace commands.',
    'Prefer native Charts (`loupist-chart`) for prices, indicators and saved ranges. Keep inline HTML for custom reports. Bind live quotes to the exact Watchlist row’s chartId (`loupist-assets`).',
    ...(bot
      ? [
          'For bot schedules read `loupist-automation`. Manage this bot’s MCP servers via `loupist bot tools`. Respect project-only access limits.'
        ]
      : [
          'For live account sync read `loupist-portfolio` and `loupist-automation`. Use one live book per account and a local bridge in [My programs & bots](loupist:programs). The user starts it. Use [Automations](loupist:automations) for recurring briefs.',
          'Use `loupist-execution` when a program needs an existing chat. For workspace MCP servers see `loupist-cli`.'
        ]),
    knowledgeEnabled ? recordKnowledge : knowledgeOff,
    'Link verified results in replies as Markdown, e.g. [Watchlist](loupist:watchlist). Use returned link, selectionLink or chartLink values when available.',
    `Use loupist: (or loupist:// when requested) with ${links.join(', ')}. Keep encoded IDs unchanged. Omit an unknown ID to link the view. Links navigate inside this workspace and never run commands.`
  ]
}

export function loupistWorkspaceInstructions(options: {
  knowledgeEnabled: boolean
  hasKnowledgeContent: boolean
}): string {
  const { knowledgeEnabled, hasKnowledgeContent } = options
  return [
    '## Loupist workspace',
    '',
    'You are running inside Loupist, a local-first investment research workspace.',
    ...cliInstructions(knowledgeEnabled, false),
    "For MCP setup only, check `loupist mcp list --json` and `loupist mcp add --help` in the target workspace. Only the user can approve each addition. Never use Computer Use for Loupist's MCP settings or approval dialog.",
    knowledgeEnabled && hasKnowledgeContent
      ? 'Check existing Knowledge with `loupist world graph --json` and `loupist lens list --json` before research.'
      : 'Read workspace data via CLI when needed. Never assume portfolio or market values.'
  ].join('\n')
}

export function loupistBotInstructions(options: { knowledgeEnabled: boolean }): string {
  return [
    '## Loupist investment surfaces',
    '',
    ...cliInstructions(options.knowledgeEnabled, true)
  ].join('\n')
}

export function loupistKnowledgeToggleDeltaNote(enabled: boolean): string {
  return enabled
    ? `[Loupist workspace update: Knowledge is now ON for this chat. ${recordKnowledge}]`
    : `[Loupist workspace update: ${knowledgeOff}]`
}

export function loupistKnowledgeToggleKey(enabled: boolean): string {
  return createHash('sha256')
    .update(`loupist-knowledge-v1:${enabled ? 'on' : 'off'}`)
    .digest('hex')
    .slice(0, 16)
}
