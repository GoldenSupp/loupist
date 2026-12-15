import { createHash } from 'node:crypto'

const recordKnowledge =
  'Read `loupist skills get loupist-research` before saving verified findings. Use `loupist world propose --stdin` for a sourced link between two distinct named entities. Keep figures, dates and units out of graph labels. Use `loupist knowledge ingest --stdin` for original structured data. Use Lens only for user-defined conditions. After a confirmed save, tell the user in one line what you saved and where.'

function cliInstructions(knowledgeEnabled: boolean, bot: boolean): string[] {
  const guides = [
    ...(bot ? [] : ['loupist-cli']),
    'loupist-chart',
    'loupist-portfolio',
    'loupist-assets',
    ...(knowledgeEnabled ? ['loupist-research'] : []),
    'loupist-automation'
  ]
  const knowledge = knowledgeEnabled ? ' World and Lens,' : ''
  return [
    `Use \`loupist\` (\`--json\` supported) for workspace charts, watchlists, portfolios,${knowledge} and local automations.`,
    'Prefer the native interactive Chart (`loupist chart`) for symbol prices, candlesticks and indicators. Reserve Inline visuals HTML for multi-asset comparison dashboards, custom reports and diagrams.',
    ...(knowledgeEnabled ? [recordKnowledge] : []),
    `Load guides on demand with \`loupist skills get <name>\` (${guides.map((name) => `\`${name}\``).join(', ')}).`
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
    "Use `loupist mcp list` and `loupist mcp add --help` for local workspace MCP servers. Only the user can approve additions in Loupist. Never use Computer Use for Loupist's MCP settings or approval dialog.",
    knowledgeEnabled && hasKnowledgeContent
      ? 'Check existing workspace Knowledge with `loupist world` and `loupist lens` before starting research.'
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
    : '[Loupist workspace update: Knowledge is now OFF for this chat. Do not read or write Knowledge. Knowledge CLI calls are blocked while off.]'
}

export function loupistKnowledgeToggleKey(enabled: boolean): string {
  return createHash('sha256')
    .update(`loupist-knowledge-v1:${enabled ? 'on' : 'off'}`)
    .digest('hex')
    .slice(0, 16)
}
