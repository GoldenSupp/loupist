export const LOUPIST_TOPICS = [
  'loupist-execution',
  'loupist-obsidian',
  'loupist-assets',
  'loupist-chart',
  'loupist-portfolio',
  'loupist-research',
  'rule-test',
  'loupist-automation'
]

export function publicTopic(source) {
  return source.replace(/^orca-/, 'loupist-')
}

// Keep upstream guide paths, reference files and historical topic aliases stable.
export function guideCopy(markdown) {
  return markdown
    .replace(/"\$\{ORCA_CLI_COMMAND:-(?:orca|loupist)\}"|"\$ORCA_CLI_COMMAND"/g, 'loupist')
    .replaceAll('ORCA_CLI_COMMAND', 'LOUPIST_CLI_COMMAND')
    .replace(
      /\borca-(?=cli|computer-use|emulator|jira|linear|per-workspace-env|plugin-authoring|execution|setup)\b/g,
      'loupist-'
    )
    .replace(/\b([aA])n Orca\b/g, '$1 Loupist')
    .replace(/\bOrca\b/g, 'Loupist')
    .replace(/(?<![\w./-])(?:ORCA|orca(?:-ide|-dev)?)(?![\w:./-])/g, (word) =>
      word === 'orca-dev' ? 'loupist-dev' : 'loupist'
    )
}
