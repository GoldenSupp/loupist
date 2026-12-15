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
  type BundleFileSpec,
  ensureVerifiedBundleBase,
  ensureVerifiedRoot,
  verifyImmutableBundleReadOnly
} from './safe-bundle-fs'
import {
  cleanupStageDirSafely,
  createExclusiveStageDir,
  createStageDir,
  publishStagedBundle,
  writeStageFile
} from './safe-bundle-stage'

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

const BUNDLE_BASE_NAME = 'loupist-bundled-skills'

function buildBundleSpec(
  entries: readonly BundledSkillSource[],
  digest: string
): {
  expectedDirs: readonly (readonly string[])[]
  expectedFiles: readonly BundleFileSpec[]
} {
  const expectedDirs: (readonly string[])[] = [
    ['.claude-plugin'],
    ['skills'],
    ['.claude'],
    ['.claude', 'skills'],
    ...entries.map((entry) => ['skills', entry.name]),
    ...entries.map((entry) => ['.claude', 'skills', entry.name])
  ]
  const expectedFiles: BundleFileSpec[] = [
    { segments: ['.claude-plugin', 'plugin.json'], content: PLUGIN_MANIFEST },
    { segments: ['.manifest.json'], content: JSON.stringify({ digest }) },
    ...entries.map((entry) => ({
      segments: ['skills', entry.name, 'SKILL.md'],
      content: entry.text
    })),
    ...entries.map((entry) => ({
      segments: ['.claude', 'skills', entry.name, 'SKILL.md'],
      content: entry.text
    }))
  ]
  return { expectedDirs, expectedFiles }
}

async function materializeSkillsRoot(
  stateDir: string,
  variant: string,
  entries: readonly BundledSkillSource[],
  digest: string
): Promise<string> {
  const targetDirName = `${variant}-${digest.slice(0, 16)}`
  const rootReal = await ensureVerifiedRoot(stateDir)
  const bundleBase = await ensureVerifiedBundleBase(rootReal, BUNDLE_BASE_NAME)
  const { expectedDirs, expectedFiles } = buildBundleSpec(entries, digest)
  const status = await verifyImmutableBundleReadOnly(
    rootReal,
    BUNDLE_BASE_NAME,
    targetDirName,
    expectedDirs,
    expectedFiles
  )
  const targetPath = join(bundleBase.path, targetDirName)
  if (status === 'valid') {
    return targetPath
  }

  const stage = await createExclusiveStageDir(rootReal, bundleBase)
  const createdDirs: (readonly string[])[] = []
  const createdFiles: (readonly string[])[] = []
  let cleanedOrPublished = false
  try {
    for (const dirSegments of expectedDirs) {
      await createStageDir(stage, dirSegments)
      createdDirs.push(dirSegments)
    }
    for (const fileSpec of expectedFiles) {
      const dirSegments = fileSpec.segments.slice(0, -1)
      const fileName = fileSpec.segments.at(-1)
      if (!fileName) {
        throw new Error(`unsafe_bundle_name:${fileName}`)
      }
      await writeStageFile(stage, dirSegments, fileName, fileSpec.content)
      createdFiles.push(fileSpec.segments)
    }
    await publishStagedBundle({
      stage,
      targetDirName,
      expectedDirs,
      expectedFiles
    })
    cleanedOrPublished = true
    return targetPath
  } catch (error) {
    cleanedOrPublished = true
    await cleanupStageDirSafely(stage, createdDirs, createdFiles).catch(() => {})
    if (error instanceof Error && error.message.startsWith('bundle_already_exists:')) {
      const concurrent = await verifyImmutableBundleReadOnly(
        rootReal,
        BUNDLE_BASE_NAME,
        targetDirName,
        expectedDirs,
        expectedFiles
      )
      if (concurrent === 'valid') {
        return targetPath
      }
    }
    throw error
  } finally {
    if (!cleanedOrPublished) {
      await cleanupStageDirSafely(stage, createdDirs, createdFiles).catch(() => {})
    }
  }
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
  const digest = bundleDigest(entries)
  const targetDirName = `${variant}-${digest.slice(0, 16)}`
  const pluginDirKey = join(stateDir, BUNDLE_BASE_NAME, targetDirName)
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
