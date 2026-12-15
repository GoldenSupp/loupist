import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentType } from '../../../shared/agent-status/contracts/agent-status-types'
import {
  AGENT_SESSION_RECORD_SCHEMA_VERSION,
  type AgentSessionRecord
} from '../../../shared/agent-session/lifecycle/agent-session-record'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { NO_LINKED_SKILLS } from '../../native-chat/native-chat-skill-roots'
import type { StructuredAgentSessionRuntimeDeps } from '../../runtime/agent-session/installation/structured-agent-session-runtime-contract'
import {
  LOUPIST_BASE_SKILL_NAMES,
  LOUPIST_KNOWLEDGE_SKILL_NAMES,
  prepareBundledLoupistSkills
} from './bundled-skills-delivery'
import {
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
import { withLoupistSessionContext } from './session-context'
import { loupistBotInstructions, loupistWorkspaceInstructions } from './session-instructions'

const USER_MESSAGE: AgentJournalMessageItem = {
  kind: 'message',
  role: 'user',
  blocks: [{ type: 'text', text: 'Analyze NVDA' }]
}

function makeRecord(overrides: {
  sessionId?: string
  workspaceId?: string
  provider?: AgentType
  chainLength?: number
}): AgentSessionRecord {
  const sessionId = overrides.sessionId ?? 'sess-1'
  const provider = overrides.provider ?? 'claude'
  return {
    schemaVersion: AGENT_SESSION_RECORD_SCHEMA_VERSION,
    sessionId,
    location: {
      executionHostId: LOCAL_EXECUTION_HOST_ID,
      wslDistro: null,
      workspaceId: overrides.workspaceId ?? 'repo-1::/tmp/ws',
      workspaceKind: 'git-worktree'
    },
    provider,
    providerHandleChain: Array.from({ length: overrides.chainLength ?? 0 }, (_, idx) => ({
      linkId: `link-${idx}`,
      mintedAtFence: 1,
      origin: 'created' as const,
      observedAt: 1,
      handle: { transport: 'claude-sdk' as const, agent: provider, nativeId: `native-${idx}` }
    })),
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/tmp/home' },
    lease: {
      sessionId,
      runtimeKind: 'native',
      runtimeFence: 1,
      handoffStage: null,
      provenHandleLinkId: null,
      ownerProcess: null,
      reservedSpawnToken: null,
      leaseDeadlineAt: 0,
      lastRenewedAt: 0,
      handoffOperationId: null,
      claimKeyId: 'k1',
      claimStatus: 'released',
      unreconciled: false,
      deathEvidence: null
    },
    createdAt: 1,
    updatedAt: 1
  }
}

const tempRoots: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)))
  tempRoots.push(dir)
  return dir
}

function createBaseWiring(opts: {
  botHome?: boolean
  readOnlyMode?: 'look-around' | 'reply-only' | null
  botInstructions?: string | null
  botOwnSkills?: string[]
  botLinkedSkills?: typeof NO_LINKED_SKILLS
}): Required<
  Pick<
    StructuredAgentSessionRuntimeDeps,
    | 'isBotHome'
    | 'readOnlySession'
    | 'resolveSessionInstructions'
    | 'resolveSessionOwnSkills'
    | 'resolveSessionLinkedSkills'
    | 'prepareSessionLinkedSkills'
    | 'turnContext'
  >
> {
  return {
    isBotHome: () => opts.botHome === true,
    readOnlySession: () => opts.readOnlyMode ?? null,
    resolveSessionInstructions: async () =>
      opts.botHome ? (opts.botInstructions ?? '## Bot preamble\nFollow SOUL.md.') : null,
    resolveSessionOwnSkills: async () => opts.botOwnSkills ?? [],
    resolveSessionLinkedSkills: async () => opts.botLinkedSkills ?? NO_LINKED_SKILLS,
    prepareSessionLinkedSkills: async () => opts.botLinkedSkills ?? NO_LINKED_SKILLS,
    turnContext: {
      plan: async () => null,
      launchUpdate: async () => null
    }
  }
}

describe('Loupist session context & bundled skill delivery', () => {
  it('delivers workspace instructions & all 8 bundled skills without writing to user global skill dirs', async () => {
    const fakeHome = await makeTempDir('loupist-home-')
    const stateDir = await makeTempDir('loupist-state-')
    vi.stubEnv('HOME', fakeHome)

    const wired = withLoupistSessionContext(createBaseWiring({}), {
      readPolicy: async () => ({ enabled: true, hasContent: true }),
      prepareSkills: ({ knowledgeEnabled }) =>
        prepareBundledLoupistSkills({ knowledgeEnabled, stateDirectory: stateDir })
    })

    const record = makeRecord({})
    const instructions = await wired.resolveSessionInstructions!(record, '/tmp/ws', null, false)
    expect(instructions).toContain('## Loupist workspace')
    expect(instructions).toContain('loupist-research')
    expect(instructions).toContain('loupist-obsidian')
    expect(instructions).toContain('World proposals')
    for (const forbidden of ['DCF', 'Black-Scholes', 'AIE1', 'TaintClass', 'Separate authority']) {
      expect(instructions).not.toContain(forbidden)
    }

    const ownSkills = await wired.resolveSessionOwnSkills!(record)
    const linked = await wired.resolveSessionLinkedSkills!(record)
    const pluginDir = linked.root?.pluginDir
    expect(pluginDir).toMatch(/\/loupist-bundled-skills\/full-[0-9a-f]{16}$/)

    const expectedAll = [...LOUPIST_BASE_SKILL_NAMES, ...LOUPIST_KNOWLEDGE_SKILL_NAMES]
    expect(ownSkills).toHaveLength(expectedAll.length)
    for (const name of expectedAll) {
      expect(ownSkills.some((folder) => folder.endsWith(`/skills/${name}`))).toBe(true)
      expect(existsSync(join(pluginDir!, '.claude', 'skills', name, 'SKILL.md'))).toBe(true)
    }
    const pluginRaw = await readFile(join(pluginDir!, '.claude-plugin', 'plugin.json'), 'utf8')
    expect(JSON.parse(pluginRaw).name).toBe('loupist-workspace-skills')

    expect(linked.root?.skillsRoot).toBe(join(pluginDir!, 'skills'))
    expect(linked.projects[0]?.skills.map((s) => s.name)).toEqual(expectedAll)

    const prepared = await wired.prepareSessionLinkedSkills!(record)
    expect(prepared.projects[0]?.skills.map((s) => s.name)).toEqual(expectedAll)

    expect(existsSync(join(fakeHome, '.agents', 'skills'))).toBe(false)
    expect(existsSync(join(fakeHome, '.claude', 'skills'))).toBe(false)
    expect(existsSync(join(fakeHome, '.codex', 'skills'))).toBe(false)
  })

  it('stays quiet when Knowledge has no records/sources, and gates Knowledge prompts/skills when OFF', async () => {
    const stateDir = await makeTempDir('loupist-state-')
    const emptyPrompt = loupistWorkspaceInstructions({
      knowledgeEnabled: true,
      hasKnowledgeContent: false
    })
    expect(emptyPrompt).not.toContain('World proposals')
    expect(emptyPrompt).toContain('loupist-research')

    const wiredOff = withLoupistSessionContext(createBaseWiring({}), {
      readPolicy: async () => ({ enabled: false, hasContent: true }),
      prepareSkills: ({ knowledgeEnabled }) =>
        prepareBundledLoupistSkills({ knowledgeEnabled, stateDirectory: stateDir })
    })
    const record = makeRecord({})
    const instructionsOff = await wiredOff.resolveSessionInstructions!(
      record,
      '/tmp/ws',
      null,
      false
    )
    expect(instructionsOff).toContain('## Loupist workspace')
    expect(instructionsOff).not.toContain('World')
    expect(instructionsOff).not.toContain('Obsidian')
    expect(instructionsOff).not.toContain('loupist-research')
    expect(instructionsOff).not.toContain('loupist-obsidian')

    const ownOff = await wiredOff.resolveSessionOwnSkills!(record)
    expect(ownOff).toHaveLength(LOUPIST_BASE_SKILL_NAMES.length)
    for (const knowledgeSkill of LOUPIST_KNOWLEDGE_SKILL_NAMES) {
      expect(ownOff.some((p) => p.endsWith(`/skills/${knowledgeSkill}`))).toBe(false)
    }
    const linkedOff = await wiredOff.resolveSessionLinkedSkills!(record)
    expect(linkedOff.projects[0]?.skills.map((s) => s.name)).toEqual([...LOUPIST_BASE_SKILL_NAMES])
  })

  it('appends shorter pointer for bot chats while preserving bot preamble and bot linkedSkills', async () => {
    const botLinked = {
      root: { skillsRoot: '/bot/linked/skills', pluginDir: '/bot/linked', linksOut: true as const },
      projects: [{ name: 'Alpha', repoPath: '/repos/alpha', skills: [] }]
    }
    const wired = withLoupistSessionContext(
      createBaseWiring({
        botHome: true,
        botInstructions:
          '## Bot preamble\nAct as research analyst.\n\n## Bound project\nOnly Alpha.',
        botOwnSkills: ['/bot/skills/custom'],
        botLinkedSkills: botLinked
      }),
      {
        readPolicy: async () => ({ enabled: true, hasContent: true }),
        prepareSkills: async () => null
      }
    )
    const record = makeRecord({ workspaceId: 'folder:bot-1' })
    const instructions = await wired.resolveSessionInstructions!(record, '/bot', null, false)
    expect(instructions).toContain('## Bot preamble')
    expect(instructions).toContain('## Bound project')
    expect(instructions).toContain('## Loupist investment surfaces')
    expect(loupistBotInstructions({ knowledgeEnabled: false })).not.toContain('loupist-research')
    expect(await wired.resolveSessionLinkedSkills!(record)).toBe(botLinked)
    expect(await wired.prepareSessionLinkedSkills!(record)).toBe(botLinked)
  })

  it('strictly excludes readOnly (look-around) and toolFree (reply-only) sessions', async () => {
    const stateDir = await makeTempDir('loupist-state-')
    for (const readOnlyMode of ['look-around', 'reply-only'] as const) {
      const wired = withLoupistSessionContext(
        createBaseWiring({
          botHome: true,
          botInstructions: 'Look around prompt.',
          botOwnSkills: [],
          readOnlyMode
        }),
        {
          readPolicy: async () => ({ enabled: true, hasContent: true }),
          prepareSkills: ({ knowledgeEnabled }) =>
            prepareBundledLoupistSkills({ knowledgeEnabled, stateDirectory: stateDir })
        }
      )
      const record = makeRecord({ sessionId: `ro-${readOnlyMode}` })
      const instructions = await wired.resolveSessionInstructions!(record, '/tmp/ws', null, false)
      expect(instructions).toBe('Look around prompt.')
      expect(instructions).not.toContain('Loupist workspace')
      expect(instructions).not.toContain('Loupist investment surfaces')
      expect(await wired.resolveSessionOwnSkills!(record)).toEqual([])
      expect(await wired.resolveSessionLinkedSkills!(record)).toEqual(NO_LINKED_SKILLS)
      expect(await wired.turnContext!.plan(record.sessionId, USER_MESSAGE)).toBeNull()
    }
  })

  it('emits hash-deduped mid-session toggle delta notes on instructionsEachStart=false sessions', async () => {
    let knowledgeEnabled = true
    const wired = withLoupistSessionContext(createBaseWiring({}), {
      readPolicy: async () => ({ enabled: knowledgeEnabled, hasContent: true }),
      prepareSkills: async () => null
    })
    const record = makeRecord({ sessionId: 'sess-toggle', chainLength: 0 })
    await wired.resolveSessionInstructions!(record, '/tmp/ws', null, false)

    // No change since launch -> no delta note.
    expect(await wired.turnContext!.plan('sess-toggle', USER_MESSAGE)).toBeNull()

    // Toggle OFF mid-session, but agent did not take the turn -> resends until given().
    knowledgeEnabled = false
    const offAttempt1 = await wired.turnContext!.plan('sess-toggle', USER_MESSAGE)
    expect(offAttempt1?.text).toContain('Knowledge is now OFF for this chat')
    const offAttempt2 = await wired.turnContext!.plan('sess-toggle', USER_MESSAGE)
    expect(offAttempt2?.text).toContain('Knowledge is now OFF for this chat')
    offAttempt2!.given({ instructionsRecorded: false })

    // Once accepted, subsequent turn is deduplicated.
    expect(await wired.turnContext!.plan('sess-toggle', USER_MESSAGE)).toBeNull()

    // Toggle back ON mid-session via launchUpdate -> emits ON delta note and deduplicates after given().
    knowledgeEnabled = true
    const onPlan = await wired.turnContext!.launchUpdate!('sess-toggle', USER_MESSAGE)
    expect(onPlan?.text).toContain('Knowledge is now ON for this chat')
    onPlan!.given({ instructionsRecorded: false })
    expect(await wired.turnContext!.plan('sess-toggle', USER_MESSAGE)).toBeNull()
  })

  it('fails best-effort when bundled skills root cannot be written without throwing', async () => {
    const fileAsRoot = join(await makeTempDir('loupist-bad-'), 'not-a-dir')
    await writeFile(fileAsRoot, 'blocked', 'utf8')
    const warn = vi.fn()
    const result = await prepareBundledLoupistSkills({
      knowledgeEnabled: true,
      stateDirectory: fileAsRoot,
      logger: { warn }
    })
    expect(result).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('refuses symlinked/tampered immutable bundles and leaves pre-existing symlinked folders untouched', async () => {
    const stateDir = await makeTempDir('loupist-symlink-state-')
    const outsideDir = await makeTempDir('loupist-outside-')
    const sentinelDir = join(outsideDir, 'stale')
    const sentinelFile = join(sentinelDir, 'keep.txt')
    await mkdir(sentinelDir, { recursive: true })
    await writeFile(sentinelFile, 'do-not-delete', 'utf8')

    // Pre-plant symlink at legacy loupist-bundled-skills/full/skills -> outsideDir.
    const legacyFullDir = join(stateDir, 'loupist-bundled-skills', 'full')
    await mkdir(legacyFullDir, { recursive: true })
    await symlink(outsideDir, join(legacyFullDir, 'skills'))
    const warn = vi.fn()

    // Staging uses an exclusive mkdtemp dir and never touches/prunes legacy dirs or outsideDir.
    const clean = await prepareBundledLoupistSkills({
      knowledgeEnabled: true,
      stateDirectory: stateDir,
      logger: { warn }
    })
    expect(clean).not.toBeNull()
    expect(await readFile(sentinelFile, 'utf8')).toBe('do-not-delete')
    expect(existsSync(join(outsideDir, 'loupist-cli'))).toBe(false)

    // Swapping SKILL.md inside the content-addressed immutable dir fails closed with zero writes/deletes.
    const skillMd = join(clean!.pluginDir, 'skills', 'loupist-cli', 'SKILL.md')
    await unlink(skillMd)
    await symlink(sentinelFile, skillMd)
    await expect(
      prepareBundledLoupistSkills({
        knowledgeEnabled: true,
        stateDirectory: stateDir,
        logger: { warn }
      })
    ).resolves.toBeNull()
    expect(await readFile(sentinelFile, 'utf8')).toBe('do-not-delete')
  })

  it('aborts stage writes/publish cleanly when any parent directory is swapped to a symlink', async () => {
    const stateDir = await makeTempDir('loupist-parent-swap-')
    const outsideDir = await makeTempDir('loupist-parent-outside-')
    const sentinelDir = join(outsideDir, 'stale')
    const sentinelFile = join(sentinelDir, 'keep.txt')
    await mkdir(sentinelDir, { recursive: true })
    await writeFile(sentinelFile, 'intact', 'utf8')

    const rootReal = await ensureVerifiedRoot(stateDir)
    const bundleBase = await ensureVerifiedBundleBase(rootReal, 'loupist-bundled-skills')

    // Swap `.claude-plugin` inside stage to a symlink before writeStageFile -> throws & zero external files.
    const stage1 = await createExclusiveStageDir(rootReal, bundleBase)
    const stage1PluginDir = await createStageDir(stage1, ['.claude-plugin'])
    await rm(stage1PluginDir, { recursive: true, force: true })
    await symlink(outsideDir, stage1PluginDir)
    await expect(
      writeStageFile(stage1, ['.claude-plugin'], 'plugin.json', '{"name":"loupist"}')
    ).rejects.toThrow(/linked_bundle_dir/)
    expect(existsSync(join(outsideDir, 'plugin.json'))).toBe(false)

    // Swap `skills` inside stage to a symlink before createStageDir -> throws & zero external dirs.
    const stage2 = await createExclusiveStageDir(rootReal, bundleBase)
    const stage2Skills = await createStageDir(stage2, ['skills'])
    await rm(stage2Skills, { recursive: true, force: true })
    await symlink(outsideDir, stage2Skills)
    await expect(createStageDir(stage2, ['skills', 'loupist-cli'])).rejects.toThrow(
      /linked_bundle_dir/
    )
    expect(existsSync(join(outsideDir, 'loupist-cli'))).toBe(false)

    // Build a valid stage, swap `loupist-bundled-skills` base to a symlink before publish -> fails closed.
    const root2 = await ensureVerifiedRoot(await makeTempDir('loupist-base-swap-'))
    const base2 = await ensureVerifiedBundleBase(root2, 'loupist-bundled-skills')
    const stage3 = await createExclusiveStageDir(root2, base2)
    await createStageDir(stage3, ['.claude-plugin'])
    await writeStageFile(stage3, ['.claude-plugin'], 'plugin.json', '{"name":"x"}')
    const expectedDirs = [['.claude-plugin']]
    const expectedFiles = [{ segments: ['.claude-plugin', 'plugin.json'], content: '{"name":"x"}' }]
    expect(
      await verifyImmutableBundleReadOnly(
        root2,
        'loupist-bundled-skills',
        'full-test0001',
        expectedDirs,
        expectedFiles
      )
    ).toBe('missing')
    await rm(base2.path, { recursive: true, force: true })
    await symlink(outsideDir, base2.path)
    await expect(
      publishStagedBundle({
        stage: stage3,
        targetDirName: 'full-test0002',
        expectedDirs,
        expectedFiles
      })
    ).rejects.toThrow(/linked_bundle_dir/)
    expect(existsSync(join(outsideDir, 'full-test0002'))).toBe(false)
    expect(await readFile(sentinelFile, 'utf8')).toBe('intact')

    // cleanupStageDirSafely cleans up an intact stage cleanly without recursive rm.
    const root3 = await ensureVerifiedRoot(await makeTempDir('loupist-clean-stage-'))
    const base3 = await ensureVerifiedBundleBase(root3, 'loupist-bundled-skills')
    const stage4 = await createExclusiveStageDir(root3, base3)
    await createStageDir(stage4, ['.claude-plugin'])
    await writeStageFile(stage4, ['.claude-plugin'], 'plugin.json', '{"name":"x"}')
    await cleanupStageDirSafely(stage4, [['.claude-plugin']], [['.claude-plugin', 'plugin.json']])
    expect(existsSync(stage4.path)).toBe(false)
  })

  it('resets tracking on workspace change and guards late receipts across generations', async () => {
    const policyByWs: Record<string, boolean> = { 'ws-1': true, 'ws-2': false }
    const wired = withLoupistSessionContext(createBaseWiring({}), {
      readPolicy: async (workspaceId) => ({
        enabled: policyByWs[workspaceId] ?? true,
        hasContent: true
      }),
      prepareSkills: async () => null
    })

    // Start sess-move in ws-1 (Knowledge ON).
    const firstRecord = makeRecord({ sessionId: 'sess-move', workspaceId: 'ws-1', chainLength: 0 })
    const ws1Instructions = await wired.resolveSessionInstructions!(
      firstRecord,
      '/ws1',
      null,
      false
    )
    expect(ws1Instructions).toContain('loupist-research')

    // Resume same session ID in ws-2 (Knowledge OFF, cached instructionsEachStart=false).
    const movedRecord = makeRecord({ sessionId: 'sess-move', workspaceId: 'ws-2', chainLength: 1 })
    await wired.resolveSessionInstructions!(movedRecord, '/ws2', null, false)

    // Next turn evaluates ws-2 policy -> emits OFF delta against previously delivered ON state.
    const planOff = await wired.turnContext!.plan('sess-move', USER_MESSAGE)
    expect(planOff?.text).toContain('Knowledge is now OFF for this chat')

    // Move to ws-3 before stale planOff.given fires -> stale receipt must not clobber ws-3 state.
    const thirdRecord = makeRecord({ sessionId: 'sess-move', workspaceId: 'ws-3', chainLength: 1 })
    await wired.resolveSessionInstructions!(thirdRecord, '/ws3', null, true)
    planOff!.given({ instructionsRecorded: false })
    expect(await wired.turnContext!.plan('sess-move', USER_MESSAGE)).toBeNull()
  })
})
