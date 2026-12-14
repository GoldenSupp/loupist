import { createHash } from 'node:crypto'

const BASE_GUIDES = [
  'loupist-cli',
  'loupist-chart',
  'loupist-portfolio',
  'loupist-assets',
  'loupist-automation'
] as const

const KNOWLEDGE_GUIDES = ['loupist-research', 'loupist-obsidian'] as const

const BOT_BASE_GUIDES = [
  'loupist-chart',
  'loupist-portfolio',
  'loupist-assets',
  'loupist-automation'
] as const

function formatGuides(guides: readonly string[]): string {
  return guides.map((name) => `\`${name}\``).join(', ')
}

export function loupistWorkspaceInstructions(options: {
  knowledgeEnabled: boolean
  hasKnowledgeContent: boolean
}): string {
  const { knowledgeEnabled, hasKnowledgeContent } = options
  if (!knowledgeEnabled) {
    return [
      '## Loupist workspace',
      '',
      'You are running inside Loupist, a local-first investment research workspace.',
      'Use `"${ORCA_CLI_COMMAND:-loupist}"` (`--json` supported) for workspace charts, watchlists, portfolios, and local automations.',
      `Load domain guides on demand: \`"\${ORCA_CLI_COMMAND:-loupist}" skills get <name>\` (${formatGuides(BASE_GUIDES)}).`,
      'Read workspace data via CLI when needed rather than assuming portfolio or market values.'
    ].join('\n')
  }
  const guides = [
    'loupist-cli',
    'loupist-chart',
    'loupist-portfolio',
    'loupist-assets',
    ...KNOWLEDGE_GUIDES,
    'loupist-automation'
  ]
  const habit = hasKnowledgeContent
    ? 'Before researching a company or sector, check existing workspace Knowledge (`loupist world` / mounted notes) first and save verified findings as World proposals rather than silently mutating state.'
    : 'Read workspace data via CLI when needed rather than assuming portfolio or market values.'
  return [
    '## Loupist workspace',
    '',
    'You are running inside Loupist, a local-first investment research workspace.',
    'Use `"${ORCA_CLI_COMMAND:-loupist}"` (`--json` supported) for workspace charts, watchlists, portfolios, World & Lens knowledge, mounted Obsidian/Markdown notes, and local automations.',
    `Load domain guides on demand: \`"\${ORCA_CLI_COMMAND:-loupist}" skills get <name>\` (${formatGuides(guides)}).`,
    habit
  ].join('\n')
}

export function loupistBotInstructions(options: { knowledgeEnabled: boolean }): string {
  if (!options.knowledgeEnabled) {
    return [
      '## Loupist investment surfaces',
      '',
      `Use \`"\${ORCA_CLI_COMMAND:-loupist}"\` (\`--json\` supported) for workspace charts, watchlists, portfolios, and automations. Load guides on demand via \`"\${ORCA_CLI_COMMAND:-loupist}" skills get <name>\` (${formatGuides(BOT_BASE_GUIDES)}).`
    ].join('\n')
  }
  const guides = [
    'loupist-chart',
    'loupist-portfolio',
    'loupist-assets',
    ...KNOWLEDGE_GUIDES,
    'loupist-automation'
  ]
  return [
    '## Loupist investment surfaces',
    '',
    `Use \`"\${ORCA_CLI_COMMAND:-loupist}"\` (\`--json\` supported) for workspace charts, watchlists, portfolios, World & Lens knowledge, mounted Obsidian notes, and automations. Load guides on demand via \`"\${ORCA_CLI_COMMAND:-loupist}" skills get <name>\` (${formatGuides(guides)}).`
  ].join('\n')
}

export function loupistKnowledgeToggleDeltaNote(enabled: boolean): string {
  return enabled
    ? '[Loupist workspace update: Knowledge is now ON for this chat. You may inspect World, Lens, and mounted Obsidian/Markdown notes via `"${ORCA_CLI_COMMAND:-loupist}"` (read-only queries are available; save verified findings as World proposals rather than mutating state).]'
    : '[Loupist workspace update: Knowledge is now OFF for this chat. Do not query World, Lens, or mounted Obsidian/Markdown sources; Knowledge CLI calls are blocked while off.]'
}

export function loupistKnowledgeToggleKey(enabled: boolean): string {
  return createHash('sha256')
    .update(`loupist-knowledge-v1:${enabled ? 'on' : 'off'}`)
    .digest('hex')
    .slice(0, 16)
}
