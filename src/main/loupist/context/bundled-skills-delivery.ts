import { lstat, readFile, readdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  SESSION_SKILLS,
  sessionSkillFiles
} from '../../../shared/skills/bundled/loupist-session-skills'
import { declaredSkillMetadata } from '../../../shared/skills/discovery/skill-metadata'
import type { LinkedSkills, NativeChatSkillRoot } from '../../native-chat/native-chat-skill-roots'
import { BUNDLED_SKILL_SOURCES } from '../../skills/bundled-skill-install/bundled-skill-sources'
import {
  currentWorkerEntryLayout,
  resolveDevCheckoutRoot
} from '../../worker-threads/worker-thread-entry-path'

export type BundledLoupistSkillsBundle = {
  pluginDir: string
  root: NativeChatSkillRoot
  skillFolders: readonly string[]
  linked: LinkedSkills
}

const stubs = new Map(BUNDLED_SKILL_SOURCES.map(({ name, text }) => [name, text]))

function resourcesDirectory(): string | null {
  const layout = currentWorkerEntryLayout(__dirname)
  if (layout.isPackaged) {
    if (layout.resourcesPath) {
      return layout.resourcesPath
    }
    // The desktop backend gets app.asar; standalone orcad gets its install directory.
    const appPath = getAppEnvironment().getAppPath()
    return basename(appPath) === 'app.asar' ? dirname(appPath) : appPath
  }
  const checkout =
    resolveDevCheckoutRoot(layout) ??
    (hasAppEnvironment() ? getAppEnvironment().getAppPath() : null)
  return checkout ? join(checkout, 'resources') : null
}

async function resolvePlugin(
  resources: string,
  variant: keyof typeof SESSION_SKILLS
): Promise<string> {
  let pluginDir = resources
  for (const segment of ['skills', 'session-bundles', variant]) {
    pluginDir = join(pluginDir, segment)
    if (!(await lstat(pluginDir)).isDirectory()) {
      throw new Error(`Invalid session skill directory: ${pluginDir}`)
    }
  }
  // Providers discover the whole plugin, including any unexpected skills or hooks.
  const files = sessionSkillFiles(variant, stubs)
  const entries = await readdir(pluginDir, { recursive: true, withFileTypes: true })
  for (const entry of entries) {
    const file = relative(pluginDir, join(entry.parentPath, entry.name)).split(sep).join('/')
    if (!entry.isDirectory() && (!entry.isFile() || !files.has(file))) {
      throw new Error(`Unexpected session skill entry: ${file}`)
    }
  }
  await Promise.all(
    Array.from(files, async ([file, expected]) => {
      if ((await readFile(join(pluginDir, file), 'utf8')) !== expected) {
        throw new Error(`Stale session skill file: ${file}`)
      }
    })
  )
  return pluginDir
}

export async function prepareBundledLoupistSkills(options: {
  knowledgeEnabled: boolean
  logger?: { warn: (message: string, meta?: Record<string, unknown>) => void }
}): Promise<BundledLoupistSkillsBundle | null> {
  const variant = options.knowledgeEnabled ? 'full' : 'base'
  try {
    const resources = resourcesDirectory()
    if (!resources || !isAbsolute(resources)) {
      return null
    }
    const pluginDir = await resolvePlugin(resources, variant)
    const root = { pluginDir, skillsRoot: join(pluginDir, 'skills') }
    const skills = SESSION_SKILLS[variant].map((name) => {
      const metadata = declaredSkillMetadata(stubs.get(name)!)
      return {
        name,
        description: metadata?.description.replace(/\s+/g, ' ').trim() ?? name,
        skillFile: join(root.skillsRoot, name, 'SKILL.md')
      }
    })
    return {
      pluginDir,
      root,
      skillFolders: skills.map(({ skillFile }) => dirname(skillFile)),
      linked: { root, projects: [{ name: 'Loupist', repoPath: pluginDir, skills }] }
    }
  } catch (error) {
    options.logger?.warn('Loupist session skills unavailable', {
      scope: 'loupistBundledSkills',
      variant,
      error
    })
    return null
  }
}
