const LOUPIST_BASE_SKILL_NAMES = [
  'loupist-cli',
  'loupist-chart',
  'loupist-portfolio',
  'loupist-assets',
  'loupist-automation',
  'loupist-execution'
] as const

export const SESSION_SKILLS = {
  base: LOUPIST_BASE_SKILL_NAMES,
  full: [...LOUPIST_BASE_SKILL_NAMES, 'loupist-research', 'loupist-obsidian']
} as const

const plugin = {
  name: 'loupist-workspace-skills',
  version: '1.0.0',
  description: 'Read-only bundled Loupist workspace skill stubs.'
}

function skillFiles(variant: keyof typeof SESSION_SKILLS): Map<string, string | null> {
  const files = new Map<string, string | null>([['.claude-plugin/plugin.json', null]])
  for (const name of SESSION_SKILLS[variant]) {
    files.set(`skills/${name}/SKILL.md`, name)
    // Claude discovers linked skills through --add-dir.
    files.set(`.claude/skills/${name}/SKILL.md`, name)
  }
  return files
}

const SESSION_SKILL_FILES = { base: skillFiles('base'), full: skillFiles('full') }

export function sessionSkillFiles(
  variant: keyof typeof SESSION_SKILLS,
  stubs: ReadonlyMap<string, string>
): Map<string, string> {
  const files = new Map<string, string>()
  for (const [file, name] of SESSION_SKILL_FILES[variant]) {
    const text = name ? stubs.get(name) : `${JSON.stringify(plugin, null, 2)}\n`
    if (!text) {
      throw new Error(`Missing session skill: ${name}`)
    }
    files.set(file, text)
  }
  return files
}

export const SESSION_SKILL_ARTIFACTS = Object.entries(SESSION_SKILL_FILES).flatMap(
  ([variant, files]) =>
    Array.from(files.keys(), (file) => `skills/session-bundles/${variant}/${file}`)
)
