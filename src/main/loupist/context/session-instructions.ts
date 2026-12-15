import { createHash } from 'node:crypto'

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
      ? 'Before researching a company or sector, check existing workspace Knowledge (`loupist world` / mounted notes) first and save verified findings as World proposals rather than silently mutating state.'
      : 'Read workspace data via CLI when needed rather than assuming portfolio or market values.'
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
    ? '[Loupist workspace update: Knowledge is now ON for this chat. You may inspect World, Lens, and mounted Obsidian/Markdown notes via `loupist`. Use read-only queries and save verified findings as World proposals.]'
    : '[Loupist workspace update: Knowledge is now OFF for this chat. Do not query World, Lens, or mounted Obsidian/Markdown sources; Knowledge CLI calls are blocked while off.]'
}

export function loupistKnowledgeToggleKey(enabled: boolean): string {
  return createHash('sha256')
    .update(`loupist-knowledge-v1:${enabled ? 'on' : 'off'}`)
    .digest('hex')
    .slice(0, 16)
}
