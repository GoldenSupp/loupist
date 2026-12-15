import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { declaredSkillMetadata } from '../../../shared/skills/discovery/skill-metadata'
import type {
  LinkedProjectSkill,
  LinkedSkills,
  NativeChatSkillRoot
} from '../../native-chat/native-chat-skill-roots'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import {
  BUNDLED_SKILL_SOURCES,
  type BundledSkillSource
} from '../../skills/bundled-skill-install/bundled-skill-sources'
import {
  assertNoLinkedEntriesAnchored,
  ensureAnchoredDir,
  ensureVerifiedRoot,
  pruneAnchoredFolders,
  readAnchoredFile,
  writeAnchoredFile
} from './safe-bundle-fs'

export const LOUPIST_BASE_SKILL_NAMES = [
  'loupist-cli',
  'loupist-chart',
  'loupist-portfolio',
  'loupist-assets',
  'loupist-automation',
  'loupist-execution'
] as const

export const LOUPIST_KNOWLEDGE_SKILL_NAMES = ['loupist-research', 'loupist-obsidian'] as const

const PLUGIN_MANIFEST = JSON.stringify(
  {
    name: 'loupist-workspace-skills',
    version: '1.0.0',
    description: 'Read-only bundled Loupist workspace skill stubs.'
  },
  null,
  2
)

export type BundledLoupistSkillsBundle = {
  pluginDir: string
  root: NativeChatSkillRoot
  skillFolders: readonly string[]
  linked: LinkedSkills
}

type LoggerLike = {
  warn: (message: string, meta?: Record<string, unknown>) => void
}

const inFlight = new Map<string, Promise<BundledLoupistSkillsBundle | null>>()

function selectedSources(
  knowledgeEnabled: boolean,
  sources: readonly BundledSkillSource[]
): BundledSkillSource[] {
  const names: readonly string[] = knowledgeEnabled
    ? [...LOUPIST_BASE_SKILL_NAMES, ...LOUPIST_KNOWLEDGE_SKILL_NAMES]
    : LOUPIST_BASE_SKILL_NAMES
  const byName = new Map(sources.map((entry) => [entry.name, entry]))
  return names.flatMap((name) => {
    const found = byName.get(name)
    return found ? [found] : []
  })
}

function bundleDigest(entries: readonly BundledSkillSource[]): string {
  const hash = createHash('sha256')
  hash.update(PLUGIN_MANIFEST)
  for (const entry of entries) {
    hash.update('\0').update(entry.name).update('\0').update(entry.text)
  }
  return hash.digest('hex')
}

async function materializeSkillsRoot(
  stateDir: string,
  variant: string,
  entries: readonly BundledSkillSource[],
  digest: string
): Promise<string> {
  const rootReal = await ensureVerifiedRoot(stateDir)
  const pluginAnchor = await ensureAnchoredDir(rootReal, ['loupist-bundled-skills', variant])
  await assertNoLinkedEntriesAnchored(pluginAnchor)

  const claudePluginAnchor = await ensureAnchoredDir(rootReal, [
    'loupist-bundled-skills',
    variant,
    '.claude-plugin'
  ])
  const skillsRootAnchor = await ensureAnchoredDir(rootReal, [
    'loupist-bundled-skills',
    variant,
    'skills'
  ])
  const claudeSkillsAnchor = await ensureAnchoredDir(rootReal, [
    'loupist-bundled-skills',
    variant,
    '.claude',
    'skills'
  ])

  const rawManifest = await readAnchoredFile(pluginAnchor, '.manifest.json')
  const currentDigest = (() => {
    if (!rawManifest) {
      return null
    }
    try {
      const parsed: unknown = JSON.parse(rawManifest)
      return parsed &&
        typeof parsed === 'object' &&
        'digest' in parsed &&
        typeof parsed.digest === 'string'
        ? parsed.digest
        : null
    } catch {
      return null
    }
  })()
  if (currentDigest === digest) {
    const pluginText = await readAnchoredFile(claudePluginAnchor, 'plugin.json')
    if (pluginText === PLUGIN_MANIFEST) {
      return pluginAnchor.path
    }
  }

  const expectedNames = new Set(entries.map((entry) => entry.name))
  await writeAnchoredFile(claudePluginAnchor, 'plugin.json', PLUGIN_MANIFEST)
  await pruneAnchoredFolders(skillsRootAnchor, expectedNames)
  await pruneAnchoredFolders(claudeSkillsAnchor, expectedNames)
  for (const entry of entries) {
    const skillDirAnchor = await ensureAnchoredDir(rootReal, [
      'loupist-bundled-skills',
      variant,
      'skills',
      entry.name
    ])
    await writeAnchoredFile(skillDirAnchor, 'SKILL.md', entry.text)
    const claudeSkillDirAnchor = await ensureAnchoredDir(rootReal, [
      'loupist-bundled-skills',
      variant,
      '.claude',
      'skills',
      entry.name
    ])
    await writeAnchoredFile(claudeSkillDirAnchor, 'SKILL.md', entry.text)
  }
  await writeAnchoredFile(pluginAnchor, '.manifest.json', JSON.stringify({ digest }))
  return pluginAnchor.path
}

function buildLinkedProjectSkills(
  skillsRoot: string,
  entries: readonly BundledSkillSource[]
): LinkedProjectSkill[] {
  return entries.map((entry) => {
    const metadata = declaredSkillMetadata(entry.text)
    return {
      name: metadata?.name ?? entry.name,
      description: metadata?.description.replace(/\s+/g, ' ').trim() ?? entry.name,
      skillFile: join(skillsRoot, entry.name, 'SKILL.md')
    }
  })
}

/** Prepares an isolated, app-managed read-only skill root without touching user global skill folders. */
export async function prepareBundledLoupistSkills(options: {
  knowledgeEnabled: boolean
  stateDirectory?: string
  sources?: readonly BundledSkillSource[]
  logger?: LoggerLike
}): Promise<BundledLoupistSkillsBundle | null> {
  const variant = options.knowledgeEnabled ? 'full' : 'no-knowledge'
  let stateDir: string
  try {
    stateDir = options.stateDirectory ?? getProfileUserDataPath()
  } catch (error) {
    options.logger?.warn('loupist bundled skills could not resolve profile state directory', {
      scope: 'loupistBundledSkills',
      error
    })
    return null
  }
  const entries = selectedSources(
    options.knowledgeEnabled,
    options.sources ?? BUNDLED_SKILL_SOURCES
  )
  if (entries.length === 0) {
    return null
  }
  const pluginDirKey = join(stateDir, 'loupist-bundled-skills', variant)
  const digest = bundleDigest(entries)
  const key = `${pluginDirKey}:${digest}`
  const existing = inFlight.get(key)
  if (existing) {
    return existing
  }
  const run = async (): Promise<BundledLoupistSkillsBundle | null> => {
    try {
      const pluginDir = await materializeSkillsRoot(stateDir, variant, entries, digest)
      const skillsRoot = join(pluginDir, 'skills')
      const root: NativeChatSkillRoot = { skillsRoot, pluginDir }
      return {
        pluginDir,
        root,
        skillFolders: entries.map((entry) => join(skillsRoot, entry.name)),
        linked: {
          root,
          projects: [
            {
              name: 'Loupist',
              repoPath: pluginDir,
              skills: buildLinkedProjectSkills(skillsRoot, entries)
            }
          ]
        }
      }
    } catch (error) {
      options.logger?.warn('loupist bundled skills could not be materialized', {
        scope: 'loupistBundledSkills',
        pluginDir: pluginDirKey,
        error
      })
      return null
    }
  }
  const task = run().finally(() => {
    if (inFlight.get(key) === task) {
      inFlight.delete(key)
    }
  })
  inFlight.set(key, task)
  return task
}
