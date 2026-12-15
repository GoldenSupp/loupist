import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentType } from '../../../shared/agent-status/contracts/agent-status-types'
import {
  AGENT_SESSION_RECORD_SCHEMA_VERSION,
  type AgentSessionRecord
} from '../../../shared/agent-session/lifecycle/agent-session-record'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { NO_LINKED_SKILLS } from '../../native-chat/native-chat-skill-roots'
import type { StructuredAgentSessionRuntimeDeps } from '../../runtime/agent-session/installation/structured-agent-session-runtime-contract'
import { prepareBundledLoupistSkills } from './bundled-skills-delivery'
import { withLoupistSessionContext } from './session-context'
import { loupistBotInstructions, loupistWorkspaceInstructions } from './session-instructions'

const BUNDLES = join(__dirname, '../../../../resources/skills/session-bundles')
const BASE = [
  'loupist-cli',
  'loupist-chart',
  'loupist-portfolio',
  'loupist-assets',
  'loupist-automation',
  'loupist-execution'
]
const FULL = [...BASE, 'loupist-research', 'loupist-obsidian']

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
  vi.restoreAllMocks()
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
  it.each([
    { variant: 'base', names: BASE, knowledgeEnabled: false },
    { variant: 'full', names: FULL, knowledgeEnabled: true }
  ])(
    'resolves the static $variant plugin without changing profile or global skills',
    async ({ variant, names, knowledgeEnabled }) => {
      const home = await makeTempDir('loupist-home-')
      const profile = join(home, 'profile')
      vi.stubEnv('HOME', home)
      vi.stubEnv('USERPROFILE', home)
      vi.spyOn(getAppEnvironment(), 'getPath').mockImplementation((name) =>
        name === 'home' ? home : profile
      )
      const dirs = [join(profile, 'loupist-bundled-skills'), join(home, '.agents', 'skills')]
      for (const dir of dirs) {
        await mkdir(dir, { recursive: true })
        await writeFile(join(dir, 'keep'), 'untouched')
      }
      const before = (await readdir(home, { recursive: true })).sort()

      const bundle = await prepareBundledLoupistSkills({ knowledgeEnabled })
      const pluginDir = join(BUNDLES, variant)
      expect(bundle?.pluginDir).toBe(pluginDir)
      expect(bundle?.skillFolders).toEqual(names.map((name) => join(pluginDir, 'skills', name)))
      expect(bundle?.linked.projects[0]?.skills.map((skill) => skill.name)).toEqual(names)
      for (const root of [join(pluginDir, 'skills'), join(pluginDir, '.claude', 'skills')]) {
        expect((await readdir(root)).sort()).toEqual([...names].sort())
      }
      expect((await readdir(home, { recursive: true })).sort()).toEqual(before)
      for (const dir of dirs) {
        expect(await readFile(join(dir, 'keep'), 'utf8')).toBe('untouched')
      }
    }
  )

  it('delivers workspace instructions and the full plugin when Knowledge is on', async () => {
    const wired = withLoupistSessionContext(createBaseWiring({}), {
      readPolicy: async () => ({ enabled: true, hasContent: true })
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
    const pluginDir = join(BUNDLES, 'full')
    expect(linked.root).toEqual({ pluginDir, skillsRoot: join(pluginDir, 'skills') })
    expect(ownSkills).toEqual(FULL.map((name) => join(pluginDir, 'skills', name)))
    expect(await wired.prepareSessionLinkedSkills!(record)).toEqual(linked)
  })

  it('stays quiet when Knowledge has no records/sources, and gates Knowledge prompts/skills when OFF', async () => {
    const emptyPrompt = loupistWorkspaceInstructions({
      knowledgeEnabled: true,
      hasKnowledgeContent: false
    })
    expect(emptyPrompt).not.toContain('World proposals')
    expect(emptyPrompt).toContain('loupist-research')

    const wiredOff = withLoupistSessionContext(createBaseWiring({}), {
      readPolicy: async () => ({ enabled: false, hasContent: true })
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
    expect(ownOff).toEqual(BASE.map((name) => join(BUNDLES, 'base', 'skills', name)))
    const linkedOff = await wiredOff.resolveSessionLinkedSkills!(record)
    expect(linkedOff.projects[0]?.skills.map((s) => s.name)).toEqual(BASE)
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
    for (const readOnlyMode of ['look-around', 'reply-only'] as const) {
      const wired = withLoupistSessionContext(
        createBaseWiring({
          botHome: true,
          botInstructions: 'Look around prompt.',
          botOwnSkills: [],
          readOnlyMode
        }),
        {
          readPolicy: async () => ({ enabled: true, hasContent: true })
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

  it('fails closed for missing and linked packaged bundles without creating or repairing them', async () => {
    const resources = await makeTempDir('loupist-resources-')
    const app = getAppEnvironment()
    vi.spyOn(app, 'isPackaged').mockReturnValue(true)
    vi.spyOn(app, 'getAppPath').mockReturnValue(join(resources, 'app.asar'))
    const prepare = () => prepareBundledLoupistSkills({ knowledgeEnabled: false })
    await expect(prepare()).resolves.toBeNull()
    expect(await readdir(resources)).toEqual([])

    const bundles = join(resources, 'skills', 'session-bundles')
    const outside = await makeTempDir('loupist-outside-')
    await cp(join(BUNDLES, 'base'), join(outside, 'base'), { recursive: true })
    const before = (await readdir(outside, { recursive: true })).sort()
    await mkdir(join(resources, 'skills'))
    await symlink(outside, bundles, 'junction')
    await expect(prepare()).resolves.toBeNull()
    await rm(bundles)
    await mkdir(bundles)
    await symlink(join(outside, 'base'), join(bundles, 'base'), 'junction')
    await expect(prepare()).resolves.toBeNull()
    expect(await readdir(bundles)).toEqual(['base'])
    expect(await realpath(join(bundles, 'base'))).toBe(join(outside, 'base'))
    expect((await readdir(outside, { recursive: true })).sort()).toEqual(before)
  })

  it('rejects unexpected Knowledge skills in a previously valid packaged base plugin', async () => {
    const resources = await makeTempDir('loupist-resources-')
    const app = getAppEnvironment()
    vi.spyOn(app, 'isPackaged').mockReturnValue(true)
    vi.spyOn(app, 'getAppPath').mockReturnValue(resources)
    const base = join(resources, 'skills', 'session-bundles', 'base')
    await cp(join(BUNDLES, 'base'), base, { recursive: true })
    const prepare = () => prepareBundledLoupistSkills({ knowledgeEnabled: false })
    expect((await prepare())?.pluginDir).toBe(base)
    const extra = join(base, '.claude', 'skills', 'loupist-research')
    await mkdir(extra)
    await writeFile(join(extra, 'SKILL.md'), 'unexpected')
    await expect(prepare()).resolves.toBeNull()
    expect(await readFile(join(extra, 'SKILL.md'), 'utf8')).toBe('unexpected')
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
