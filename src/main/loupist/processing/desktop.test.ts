import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentModelCatalogService } from '../../native-chat/agent-model-catalog/agent-model-catalog-service-contract'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { resolveProcessingChoice } from '../knowledge/builtin-processing'
import { routeMatchesChoice, stripRouteCatalog } from './contract'
import { processingCapabilities } from './desktop'
import { buildAgentRouteChoices } from './desktop-agent-catalog'
import { WORLD_PROCESSING_AGENTS } from './orca-agent'

type CatalogSources = {
  environment: {
    resolveAgentEnvironment: (
      agent: string,
      cachedOnly?: boolean
    ) => Promise<Record<string, string>>
  }
  deps: {
    resolveAgentCommandSettings?: () => {
      disabledTuiAgents?: string[]
      agentCmdOverrides?: Record<string, string>
    }
  }
}

let mockedCatalogSources: CatalogSources | null = null

vi.mock('../../runtime/agent-session/model-catalog/structured-agent-model-catalog-wiring', () => ({
  attachedCatalogLaunch: async () => mockedCatalogSources
}))

function createCatalogService(): AgentModelCatalogService {
  const probeListing = {
    models: [{ id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', isDefault: true, efforts: [] }],
    origin: 'probe' as const,
    fetchedAt: 1
  }
  const emptyListing = { models: [], origin: 'probe' as const, fetchedAt: 1 }
  return {
    captureRead: () => {
      const controller = new AbortController()
      return { retirement: 0, controller, signal: controller.signal, current: () => true }
    },
    snapshot: () => probeListing,
    demand: async () => {},
    prepareSaved: async () => emptyListing,
    captureSource: () => Object.assign(() => true, {}),
    retireContext: () => {},
    peek: () => null,
    demandAndRead: async () => emptyListing,
    read: async () => emptyListing,
    recordLiveListing: () => {},
    prewarm: async () => {},
    stop: () => {},
    providerStarted: () => {}
  }
}

const tempDirectories: string[] = []

afterEach(async () => {
  mockedCatalogSources = null
  setStructuredAgentSessionHost(null)
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  )
})

function installClaudeTestHost(env: Record<string, string>): void {
  const catalog = createCatalogService()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test installs a minimal host exposing only deps.modelCatalog required by processingCapabilities.
  setStructuredAgentSessionHost({ deps: { modelCatalog: catalog } } as never)
  mockedCatalogSources = {
    environment: { resolveAgentEnvironment: async () => env },
    deps: {
      resolveAgentCommandSettings: () => ({
        disabledTuiAgents: WORLD_PROCESSING_AGENTS.filter((agent) => agent !== 'claude'),
        agentCmdOverrides: { claude: process.execPath }
      })
    }
  }
}

describe('desktop World processing Claude route admission', () => {
  it('withholds CLI-only Claude profiles with settings endpoint override instead of falling back to CLI', async () => {
    const configDir = await mkdtemp(join(tmpdir(), 'loupist-claude-config-'))
    tempDirectories.push(configDir)
    await writeFile(
      join(configDir, 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' } }),
      'utf8'
    )

    installClaudeTestHost({
      PATH: process.env.PATH ?? '',
      HOME: configDir,
      CLAUDE_CONFIG_DIR: configDir,
      CLAUDE_CODE_OAUTH_TOKEN: 'synthetic-token'
    })

    const capability = await processingCapabilities({ check: () => {} })
    expect(capability.choices).toEqual([])
    expect(capability.reason).toBe('account')

    const beforeSend = vi.fn(async () => {})
    await expect(
      capability.execute({
        route: {
          agent: 'claude',
          provider: 'anthropic',
          model: 'claude-sonnet-4-6',
          isolation: 'tool-free'
        },
        prompt: 'Extract one fact.',
        signal: new AbortController().signal,
        beforeSend
      })
    ).rejects.toThrow('unavailable')
    expect(beforeSend).not.toHaveBeenCalled()
  })

  it('offers Claude only when the isolated SDK API-key route is available', async () => {
    const configDir = await mkdtemp(join(tmpdir(), 'loupist-claude-sdk-'))
    tempDirectories.push(configDir)

    installClaudeTestHost({
      PATH: process.env.PATH ?? '',
      HOME: configDir,
      CLAUDE_CONFIG_DIR: configDir,
      ANTHROPIC_API_KEY: 'sk-ant-test'
    })

    const capability = await processingCapabilities({ check: () => {} })
    expect(capability.reason).toBeUndefined()
    expect(capability.choices).toEqual([
      expect.objectContaining({
        agent: 'claude',
        provider: 'anthropic',
        model: 'claude-sonnet-4-6',
        isolation: 'tool-free'
      })
    ])
    expect(capability.choices[0]?.efforts).toBeUndefined()
  })
})

describe('World processing model effort catalog and resolution', () => {
  it('matches stripped persisted preferences against catalog choices and validates requested efforts', () => {
    const choices = buildAgentRouteChoices('codex', [
      {
        id: 'gpt-6.3-astra',
        label: 'GPT-6.3 Astra',
        efforts: [
          { value: 'low', label: 'Low' },
          { value: 'high', label: 'High' }
        ],
        defaultEffort: 'low',
        effortsKnown: true
      }
    ])
    const resolved = resolveProcessingChoice(choices, 'codex', 'gpt-6.3-astra', 'high')
    expect(resolved).toEqual({
      agent: 'codex',
      provider: 'openai',
      model: 'gpt-6.3-astra',
      option: 'gpt-6.3-astra',
      label: 'GPT-6.3 Astra',
      isolation: 'read-only-sandbox',
      effort: 'high'
    })
    expect(resolved?.efforts).toBeUndefined()
    expect(resolved?.defaultEffort).toBeUndefined()
    expect(routeMatchesChoice(resolved, choices[0]!)).toBe(true)
    expect(routeMatchesChoice(stripRouteCatalog(choices[0]!), choices[0]!)).toBe(true)
    expect(routeMatchesChoice({ ...resolved!, effort: 'max' }, choices[0]!)).toBe(false)
    expect(() => resolveProcessingChoice(choices, 'codex', 'gpt-6.3-astra', 'max')).toThrow(
      'unknown_effort'
    )
    expect(() => resolveProcessingChoice(choices, 'off', 'off', 'high')).toThrow('invalid_request')
  })
})
