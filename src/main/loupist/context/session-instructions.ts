import { createHash } from 'node:crypto'

const recordKnowledge =
  'Save verified research findings with their sources directly to World via `loupist world propose --stdin` or `loupist knowledge ingest --stdin`. After a successful save, tell the user in one line what you saved in Knowledge → World. Keep connected notes read-only.'

function cliInstructions(knowledgeEnabled: boolean, bot: boolean): string[] {
  const guides = [
    ...(bot ? [] : ['loupist-cli']),
    'loupist-chart',
    'loupist-portfolio',
    'loupist-assets',
    ...(knowledgeEnabled ? ['loupist-research', 'loupist-obsidian'] : []),
    'loupist-automation'
  ]
  const knowledge = knowledgeEnabled
    ? ' World & Lens knowledge, mounted Obsidian/Markdown notes,'
    : ''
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
      ? 'Check existing workspace Knowledge (`loupist world` and connected notes) before starting research.'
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
    : '[Loupist workspace update: Knowledge is now OFF for this chat. Do not read or write Knowledge, including connected notes. Knowledge CLI calls are blocked while off.]'
}

export function loupistKnowledgeToggleKey(enabled: boolean): string {
  return createHash('sha256')
    .update(`loupist-knowledge-v1:${enabled ? 'on' : 'off'}`)
    .digest('hex')
    .slice(0, 16)
}
