// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage, translate } from '@/i18n/i18n'
import { readNativeChatComposerDraft } from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import type { OpenWorkspaceObjectResult } from '../workspace-object-opener'
import type { WorkspaceApi } from '../../../../../shared/loupist/bridge'
import type { WorldPage } from '../../../../../shared/loupist/world-query'
import { KnowledgeHub } from '../KnowledgeHub'
import type { InvestmentModel } from '../investment-context'
import { emptyWorkspace } from '../investment-state'
import type { WorldCanvasContext } from './world-canvas-primitives'
import { drawWorldCanvas } from './world-canvas-renderer'
import { readWorldCanvasTheme } from './world-canvas-theme'
import { computeEdgeCurveOffsets, measureWorldCard } from './world-canvas-viewport'

const H1 = 'a'.repeat(64)
const H2 = 'b'.repeat(64)
const H3 = 'c'.repeat(64)
const N_NVDA = '1'.repeat(64)
const N_SK = '2'.repeat(64)
const C_AI = `c-${'9'.repeat(64)}`

function makeOverviewPage(): WorldPage {
  return {
    generation: 4,
    entityCount: 124,
    cursor: null,
    truncated: false,
    collapsed: true,
    restrictedRefs: [],
    hits: [
      {
        revisionId: H1,
        recordedAt: '2026-12-10T09:00:00Z',
        citation: { revisionId: H1, byteStart: 0, byteEnd: 28, selectedDigest: H2 },
        fromId: N_NVDA,
        toId: N_SK,
        from: 'NVIDIA',
        relation: 'sources_hbm_from',
        to: 'SK Hynix',
        title: 'Supply Disclosure',
        excerpt: 'SK Hynix supplies HBM4 stacks to NVIDIA.',
        contested: false,
        historical: false,
        authorityRank: 50,
        originTaintJson: ['clean'],
        score: 1,
        observation: null
      }
    ],
    nodes: [
      {
        id: C_AI,
        kind: 'supernode',
        label: 'NVIDIA',
        communityId: C_AI,
        memberCount: 14,
        topLabels: ['NVIDIA', 'SK Hynix', 'TSMC'],
        contestedCount: 1,
        evidenceCount: 18,
        authorityRanks: [50, 30],
        originTaintJson: ['clean', 'custom_connection'],
        citations: [{ revisionId: H1, byteStart: 0, byteEnd: 28, selectedDigest: H2 }]
      }
    ],
    edges: [],
    sharedNeighbors: [],
    sharedRelations: [],
    alignedMetrics: []
  }
}

function makeCommunityPage(): WorldPage {
  return {
    generation: 4,
    entityCount: 124,
    cursor: null,
    truncated: false,
    collapsed: false,
    restrictedRefs: [],
    hits: [
      {
        revisionId: H1,
        recordedAt: '2026-12-10T09:00:00Z',
        citation: {
          revisionId: H1,
          byteStart: 0,
          byteEnd: 35,
          selectedDigest: H2,
          cell: { sourceDigest: H3, byteStart: 10, byteEnd: 20, row: 4, pointer: '/revenue' }
        },
        fromId: N_NVDA,
        toId: null,
        from: 'NVIDIA',
        relation: 'reported',
        to: 'Q3 Revenue',
        title: 'Official Q3 10-Q',
        excerpt: 'Data center revenue reached 35.1B USD.',
        contested: true,
        historical: false,
        authorityRank: 50,
        originTaintJson: ['clean'],
        score: 1,
        observation: {
          version: 1,
          complete: true,
          measurement: {
            assetId: 'NVDA',
            metric: 'revenue',
            unit: 'money',
            basis: 'GAAP',
            measurementScope: 'consolidated',
            startUs: Date.UTC(2026, 6, 1) * 1000,
            endUs: Date.UTC(2026, 9, 1) * 1000,
            denomination: { currency: 'USD' }
          },
          value: { value: '35100', scale: 3 }
        }
      },
      {
        revisionId: H2,
        recordedAt: '2026-12-09T09:00:00Z',
        citation: { revisionId: H2, byteStart: 0, byteEnd: 34, selectedDigest: H3 },
        fromId: N_NVDA,
        toId: null,
        from: 'NVIDIA',
        relation: 'reported',
        to: 'Q3 Revenue',
        title: 'Broker MCP Consensus',
        excerpt: 'MCP connector estimate listed 34.4B USD.',
        contested: true,
        historical: false,
        authorityRank: 30,
        originTaintJson: ['custom_connection'],
        score: 0.9,
        observation: {
          version: 1,
          complete: true,
          measurement: {
            assetId: 'NVDA',
            metric: 'revenue',
            unit: 'money',
            basis: 'GAAP',
            measurementScope: 'consolidated',
            startUs: Date.UTC(2026, 6, 1) * 1000,
            endUs: Date.UTC(2026, 9, 1) * 1000,
            denomination: { currency: 'USD' }
          },
          value: { value: '34400', scale: 3 }
        }
      }
    ],
    nodes: [
      {
        id: N_NVDA,
        kind: 'entity',
        label: 'NVIDIA',
        communityId: C_AI,
        degree: 3,
        contestedCount: 2,
        evidenceCount: 2,
        authorityRanks: [50, 30],
        originTaintJson: ['clean', 'custom_connection'],
        citations: [{ revisionId: H1, byteStart: 0, byteEnd: 35, selectedDigest: H2 }]
      },
      {
        id: N_SK,
        kind: 'entity',
        label: 'SK Hynix',
        communityId: C_AI,
        degree: 1,
        contestedCount: 0,
        evidenceCount: 1,
        authorityRanks: [40],
        originTaintJson: ['clean'],
        citations: [{ revisionId: H3, byteStart: 0, byteEnd: 20, selectedDigest: H1 }]
      }
    ],
    edges: [
      {
        id: 'e-hbm',
        kind: 'relation',
        from: N_NVDA,
        to: N_SK,
        label: 'sources_hbm_from',
        contestedCount: 0,
        evidenceCount: 1,
        authorityRanks: [50],
        originTaintJson: ['clean'],
        citations: [{ revisionId: H1, byteStart: 0, byteEnd: 35, selectedDigest: H2 }]
      }
    ],
    sharedNeighbors: [N_NVDA],
    sharedRelations: ['sources_hbm_from'],
    alignedMetrics: []
  }
}

function makeModel(overrides: Partial<InvestmentModel> = {}): InvestmentModel {
  return {
    scope: {
      viewer: JSON.stringify(['p1', null, null, null]),
      host: 'local',
      kind: 'project',
      owner: JSON.stringify(['project', 'proj-1']),
      workspace: 'folder:ws-1',
      title: 'Semiconductors',
      workspaceName: 'Semiconductors',
      hostName: 'This Mac'
    },
    actions: {
      update: vi.fn(),
      edit: vi.fn(),
      begin: vi.fn(),
      discard: vi.fn(),
      grant: vi.fn(),
      cite: vi.fn(),
      remove: vi.fn(),
      review: vi.fn(),
      apply: vi.fn(() => true),
      statement: vi.fn(),
      addAsset: vi.fn(),
      removeAsset: vi.fn()
    },
    workspace: { ...emptyWorkspace },
    history: [],
    current: undefined,
    sessions: [{ id: 'sess-1', label: 'AI Supply Chain Chat' }],
    active: null,
    assets: [],
    open: vi.fn(),
    openObject: vi.fn((): OpenWorkspaceObjectResult => ({
      status: 'opened',
      tabId: 'tab-chart',
      groupId: 'grp-1',
      focused: true
    })),
    returnTo: vi.fn(),
    canUseSession: vi.fn(() => true),
    ...overrides
  }
}

function installMockLoupistApi(
  worldQuery: WorkspaceApi['worldQuery'],
  onKnowledge?: (request: {
    action: string
    verb?: string
    [key: string]: unknown
  }) => Promise<unknown>
) {
  const existingApi = window.api
  const loupist: WorkspaceApi = {
    programWorkspaces: async () => [],
    programs: async () => [],
    portfolio: async () => {
      throw new Error('Unexpected portfolio() call in WorldExplorer test')
    },
    worldQuery,
    knowledge: async () => {
      throw new Error('Unexpected knowledge() call in WorldExplorer test')
    },
    control: async () => ({ pending: [] }),
    subscribe: () => () => {}
  }
  if (onKnowledge) {
    Reflect.set(loupist, 'knowledge', onKnowledge)
  }
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      ...existingApi,
      loupist
    }
  })
}

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.classList.remove('dark')
})

afterEach(async () => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
  await setRendererUiLanguage('en')
  vi.restoreAllMocks()
})

describe('WorldExplorer & KnowledgeHub W3B integration', () => {
  it('shows cold-loading skeleton then renders real World directly without buried accordion', async () => {
    let resolveFirst!: (page: WorldPage) => void
    const worldQuery = vi.fn(
      () =>
        new Promise<WorldPage>((resolve) => {
          resolveFirst = resolve
        })
    )
    installMockLoupistApi(worldQuery)

    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={makeModel()} initialTab="world" />
      </TooltipProvider>
    )

    expect(container.querySelector('[data-world-skeleton="true"]')).not.toBeNull()

    await act(async () => {
      resolveFirst(makeOverviewPage())
    })

    await waitFor(() => {
      expect(container.querySelector('[data-world-explorer="true"]')).not.toBeNull()
      expect(container.querySelector('[data-world-canvas-container="true"]')).not.toBeNull()
    })
    expect(screen.getByText('124 entities in World')).toBeInTheDocument()
  })

  it('shows crisp onboarding cards when World has 0 entities with zero fake sample injection', async () => {
    const emptyPage: WorldPage = {
      generation: 0,
      entityCount: 0,
      cursor: null,
      truncated: false,
      collapsed: false,
      restrictedRefs: [],
      hits: [],
      nodes: [],
      edges: [],
      sharedNeighbors: [],
      sharedRelations: [],
      alignedMetrics: []
    }
    const worldQuery = vi.fn(async () => emptyPage)
    installMockLoupistApi(worldQuery)
    const returnTo = vi.fn()

    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={makeModel({ returnTo })} />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(container.querySelector('[data-world-empty="true"]')).not.toBeNull()
    })
    expect(screen.getByText('Start building your World graph')).toBeInTheDocument()
    expect(screen.queryByText(/LUMA/)).toBeNull()
    expect(container.querySelector('[data-world-starter="agent"]')).not.toBeNull()
    expect(container.querySelector('[data-world-starter="folder"]')).not.toBeNull()
    expect(container.querySelector('[data-world-starter="import"]')).not.toBeNull()

    fireEvent.click(container.querySelector('[data-world-starter="agent"]')!)
    expect(returnTo).toHaveBeenCalledWith('sess-1')
  })

  it('supports deleting a witness in the inspector and restoring it with 1-click Undo', async () => {
    const page = makeOverviewPage()
    page.nodes = [
      {
        id: N_NVDA,
        kind: 'entity',
        label: 'NVIDIA',
        communityId: C_AI,
        degree: 1,
        contestedCount: 0,
        evidenceCount: 1,
        authorityRanks: [50],
        originTaintJson: ['clean'],
        citations: [{ revisionId: H1, byteStart: 0, byteEnd: 28, selectedDigest: H2 }]
      }
    ]
    const worldQuery = vi.fn(async () => page)
    const knowledgeCalls: unknown[] = []
    installMockLoupistApi(worldQuery, async (req) => {
      knowledgeCalls.push(req)
      if (req.action === 'world' && req.verb === 'show') {
        return {
          revisionId: H1,
          title: 'Supply Disclosure',
          source: 'SK Hynix supplies HBM4 stacks to NVIDIA.',
          start: 0,
          end: 28,
          from: 'NVIDIA',
          relation: 'sources_hbm_from',
          to: 'SK Hynix',
          recordedAt: '2026-12-10T09:00:00Z',
          current: true,
          available: true
        }
      }
      return { status: 'committed', revisionId: H1 }
    })

    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={makeModel()} initialTab="world" />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('124 entities in World')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'List view' }))
    fireEvent.click(container.querySelector(`[data-world-list-node="${N_NVDA}"] button`)!)

    await waitFor(() => {
      expect(container.querySelector(`[data-world-delete-witness="${H1}"]`)).not.toBeNull()
    })
    fireEvent.click(container.querySelector(`[data-world-delete-witness="${H1}"]`)!)

    await waitFor(() => {
      expect(container.querySelector('[data-world-inspector-undo="true"]')).not.toBeNull()
    })
    expect(knowledgeCalls).toContainEqual(
      expect.objectContaining({ action: 'world', verb: 'withdraw', ref: H1 })
    )

    const banner = container.querySelector('[data-world-inspector-undo="true"]')
    if (!(banner instanceof HTMLElement)) {
      throw new Error('Missing world inspector undo banner')
    }
    fireEvent.click(within(banner).getByRole('button', { name: 'Undo' }))

    await waitFor(() => {
      expect(container.querySelector('[data-world-inspector-undo="true"]')).toBeNull()
    })
    expect(knowledgeCalls).toContainEqual(
      expect.objectContaining({
        action: 'world',
        verb: 'propose',
        input: JSON.stringify({
          title: 'Supply Disclosure',
          source: 'SK Hynix supplies HBM4 stacks to NVIDIA.',
          start: 0,
          end: 28,
          from: 'NVIDIA',
          relation: 'sources_hbm_from',
          to: 'SK Hynix'
        })
      })
    )
  })

  it('supports Supernode drill-down, Esc return, contested witness comparison, Ask Agent draft, Open Chart, and Compare in Lens', async () => {
    const overview = makeOverviewPage()
    const communityPage = makeCommunityPage()
    const worldQuery = vi.fn(async (req) => {
      if (req.communityId === C_AI) {
        return communityPage
      }
      return overview
    })
    installMockLoupistApi(worldQuery)

    useAppStore.setState({
      unifiedTabsByWorktree: {
        'folder:ws-1': [
          {
            id: 'tab-chat-1',
            worktreeId: 'folder:ws-1',
            groupId: 'grp-1',
            contentType: 'agent-session',
            agentSessionAgent: 'codex',
            entityId: 'sess-1',
            label: 'AI Supply Chain Chat',
            customLabel: null,
            color: null,
            sortOrder: 0,
            createdAt: 1,
            executionHostId: 'local'
          }
        ]
      }
    })

    const model = makeModel()
    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={model} initialTab="world" />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(container.querySelector('[data-world-canvas-container="true"]')).not.toBeNull()
    })

    // Select Supernode via keyboard ArrowRight on canvas and drill down with Enter.
    const canvasRegion = container.querySelector('[data-world-canvas-container="true"]')
    if (!canvasRegion) {
      throw new Error('Missing canvas container')
    }
    fireEvent.keyDown(canvasRegion, { key: 'ArrowRight' })
    await waitFor(() => {
      expect(container.querySelector(`[data-world-inspector="${C_AI}"]`)).not.toBeNull()
    })
    const superInspector = container.querySelector(`[data-world-inspector="${C_AI}"]`)
    if (!(superInspector instanceof HTMLElement)) {
      throw new Error('Missing supernode inspector')
    }
    expect(within(superInspector).getAllByText('Official filing 50').length).toBeGreaterThanOrEqual(
      1
    )
    expect(within(superInspector).getAllByText('External connector').length).toBeGreaterThanOrEqual(
      1
    )

    fireEvent.keyDown(canvasRegion, { key: 'Enter' })
    await waitFor(() => {
      expect(worldQuery).toHaveBeenCalledWith(expect.objectContaining({ communityId: C_AI }))
    })
    expect(screen.getByRole('button', { name: 'All World' })).toBeInTheDocument()

    // Switch to accessible List view and inspect NVIDIA entity with Contested witnesses.
    fireEvent.click(screen.getByRole('button', { name: 'List view' }))
    await waitFor(() => {
      expect(container.querySelector(`[data-world-list-node="${N_NVDA}"]`)).not.toBeNull()
    })
    const nvdaCardButton = container.querySelector(`[data-world-list-node="${N_NVDA}"] button`)
    if (!(nvdaCardButton instanceof HTMLButtonElement)) {
      throw new Error('Missing NVIDIA card button')
    }
    fireEvent.click(nvdaCardButton)

    await waitFor(() => {
      expect(container.querySelector(`[data-world-inspector="${N_NVDA}"]`)).not.toBeNull()
    })

    // Conflicting witnesses: BOTH rank 50 and rank 30 witnesses appear side-by-side.
    const contestedSection = container.querySelector('[data-world-contested-section="true"]')
    if (!(contestedSection instanceof HTMLElement)) {
      throw new Error('Missing contested section')
    }
    expect(contestedSection.querySelectorAll('[data-world-witness]')).toHaveLength(2)
    expect(within(contestedSection).getByText('35.1 USD')).toBeInTheDocument()
    expect(within(contestedSection).getByText('34.4 USD')).toBeInTheDocument()
    expect(within(contestedSection).getByText('Official filing 50')).toBeInTheDocument()
    expect(within(contestedSection).getByText('Custom MCP 30')).toBeInTheDocument()
    expect(
      within(contestedSection).getByText('Data center revenue reached 35.1B USD.')
    ).toBeInTheDocument()
    expect(
      within(contestedSection).getByText('MCP connector estimate listed 34.4B USD.')
    ).toBeInTheDocument()

    // Ask Agent populates draft preview ONLY — never auto-sends until Append is clicked.
    const draftScope = structuredAgentSessionDraftScopeKey('sess-1')
    expect(readNativeChatComposerDraft(draftScope).text).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Ask Agent' }))
    expect(readNativeChatComposerDraft(draftScope).text).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Append to chat draft' }))
    expect(readNativeChatComposerDraft(draftScope).text).toContain('NVIDIA')
    expect(readNativeChatComposerDraft(draftScope).text).toContain('Contested')

    // Open Chart opens split chart pane for NVDA.
    fireEvent.click(screen.getByRole('button', { name: 'Open Chart' }))
    expect(model.openObject).toHaveBeenCalledWith(
      { kind: 'chart', objectId: 'NVDA', label: 'NVDA' },
      'open-beside',
      { kind: 'user' }
    )

    // Compare in Lens jumps to Lens tab seeded with NVIDIA + SK Hynix peer.
    fireEvent.click(screen.getByRole('button', { name: 'Compare in Lens' }))
    await waitFor(() => {
      expect(container.querySelector('[data-world-lens-compare="true"]')).not.toBeNull()
    })
    expect(worldQuery).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'compare', from: N_NVDA, to: N_SK })
    )

    // Switch back to World and press Esc to return from cluster drill-down to overview.
    fireEvent.click(screen.getByRole('tab', { name: 'World' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'All World' })).toBeInTheDocument()
    })
    const explorerEl = container.querySelector('[data-world-explorer="true"]')
    if (!explorerEl) {
      throw new Error('Missing world explorer element')
    }
    fireEvent.keyDown(explorerEl, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'All World' })).toBeNull()
    })
  })

  it('supports scoped search (ppr/neighborhood), path finder (paths), and contested-only filtering', async () => {
    const communityPage = makeCommunityPage()
    const worldQuery = vi.fn(async () => communityPage)
    installMockLoupistApi(worldQuery)

    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={makeModel()} initialTab="world" />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('124 entities in World')).toBeInTheDocument()
    })

    // Contested-only toggle hides non-contested entity SK Hynix in List view while keeping NVIDIA.
    fireEvent.click(screen.getByRole('button', { name: 'List view' }))
    expect(container.querySelector(`[data-world-list-node="${N_SK}"]`)).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Contested only' }))
    expect(container.querySelector(`[data-world-list-node="${N_NVDA}"]`)).not.toBeNull()
    expect(container.querySelector(`[data-world-list-node="${N_SK}"]`)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Contested only' }))

    // Scoped search runs mode: 'ppr' then switches to 'neighborhood'.
    const searchInput = screen.getByPlaceholderText('Search companies, metrics, or citations…')
    fireEvent.change(searchInput, { target: { value: 'revenue' } })
    await waitFor(() => {
      expect(worldQuery).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'ppr', query: 'revenue' })
      )
    })
    fireEvent.click(screen.getByRole('button', { name: 'Neighborhood' }))
    await waitFor(() => {
      expect(worldQuery).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'neighborhood', query: 'revenue' })
      )
    })

    // Path finder opens From/To form and dispatches mode: 'paths'.
    fireEvent.click(screen.getByRole('button', { name: 'Find path' }))
    fireEvent.change(screen.getByLabelText('Start entity'), { target: { value: 'NVIDIA' } })
    fireEvent.change(screen.getByLabelText('Target entity'), { target: { value: 'SK Hynix' } })
    fireEvent.click(screen.getByRole('button', { name: 'Trace path' }))
    await waitFor(() => {
      expect(worldQuery).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'paths', from: 'NVIDIA', to: 'SK Hynix', hops: 4 })
      )
    })
  })

  it('renders cleanly in Korean locale and resolves distinct Light/Dark canvas themes', async () => {
    await setRendererUiLanguage('ko')
    const worldQuery = vi.fn(async () => makeCommunityPage())
    installMockLoupistApi(worldQuery)

    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={makeModel()} initialTab="world" />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('World 전체 엔티티 124개')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: '경로 찾기' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '분쟁 항목만' })).toBeInTheDocument()

    const lightTheme = readWorldCanvasTheme(container)
    expect(lightTheme.isDark).toBe(false)
    document.documentElement.classList.add('dark')
    const darkTheme = readWorldCanvasTheme(container)
    expect(darkTheme.isDark).toBe(true)
    expect(darkTheme.background).not.toBe(lightTheme.background)
  })

  it('draws HiDPI CJK/EN cards in Light & Dark modes across 960x640 and 1280x800 without jargon', async () => {
    const page = makeOverviewPage()
    const cjkEntityId = '3'.repeat(64)
    page.nodes.push({
      id: cjkEntityId,
      kind: 'entity',
      label: '삼성전자 반도체',
      communityId: C_AI,
      degree: 3,
      contestedCount: 0,
      evidenceCount: 9,
      authorityRanks: [50],
      originTaintJson: ['clean'],
      citations: []
    })
    page.edges.push({
      id: 'meta:edge:1',
      kind: 'meta',
      from: C_AI,
      to: cjkEntityId,
      label: '핵심 공급망',
      contestedCount: 1,
      evidenceCount: 4,
      authorityRanks: [50],
      originTaintJson: ['clean'],
      citations: []
    })
    const labels = new Map<string, string>([
      [C_AI, 'AI 반도체 클러스터'],
      [cjkEntityId, '삼성전자 반도체']
    ])
    const sizes = new Map(
      page.nodes.map((node) => [node.id, measureWorldCard(node, labels.get(node.id))])
    )
    const curveOffsets = computeEdgeCurveOffsets(page.edges)
    const positions = {
      [C_AI]: { x: -180, y: 0 },
      [cjkEntityId]: { x: 180, y: 24 }
    }

    const paintedTexts: string[] = []
    const transforms: number[][] = []
    const mockCtx: WorldCanvasContext = {
      save: () => undefined,
      restore: () => undefined,
      setTransform: (a, b, c, d, e, f) => {
        transforms.push([a, b, c, d, e, f])
      },
      fillRect: () => undefined,
      translate: () => undefined,
      scale: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      arc: () => undefined,
      quadraticCurveTo: () => undefined,
      closePath: () => undefined,
      stroke: () => undefined,
      fill: () => undefined,
      setLineDash: () => undefined,
      measureText: (text) => ({ width: text.length * 7 }),
      fillText: (text) => {
        paintedTexts.push(text)
      },
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      globalAlpha: 1,
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'top'
    }

    const worldQuery = vi.fn(async () => page)
    installMockLoupistApi(worldQuery)
    await setRendererUiLanguage('ko')
    const { container } = render(
      <TooltipProvider>
        <KnowledgeHub model={makeModel()} initialTab="world" />
      </TooltipProvider>
    )
    await waitFor(() => {
      expect(screen.getByText('World 전체 엔티티 124개')).toBeInTheDocument()
    })

    const lightTheme = readWorldCanvasTheme(container)
    document.documentElement.classList.add('dark')
    const darkTheme = readWorldCanvasTheme(container)
    document.documentElement.classList.remove('dark')

    for (const [width, height, theme] of [
      [960, 640, lightTheme],
      [1280, 800, darkTheme]
    ] as const) {
      drawWorldCanvas(mockCtx, {
        width,
        height,
        dpr: 2,
        camera: { x: 0, y: 0, zoom: 1 },
        theme,
        nodes: page.nodes,
        edges: page.edges,
        displayLabels: labels,
        positions,
        sizes,
        curveOffsets,
        selectedItem: { kind: 'node', id: C_AI },
        hoveredItem: { kind: 'edge', id: 'meta:edge:1' },
        t: translate
      })
    }

    expect(transforms).toEqual([
      [2, 0, 0, 2, 0, 0],
      [2, 0, 0, 2, 0, 0]
    ])
    expect(paintedTexts.some((txt) => txt.includes('AI 반도체'))).toBe(true)
    expect(paintedTexts.some((txt) => txt.includes('삼성전자'))).toBe(true)
    expect(paintedTexts.some((txt) => txt.includes('핵심 공급망'))).toBe(true)

    // Ensure rendered DOM copy exposes no internal protocol or system jargon.
    const visibleCopy = `${container.textContent ?? ''}\n${paintedTexts.join(' ')}`
    expect(visibleCopy).not.toMatch(
      /\b(AIE1|CSR|PPR|origin_taint_json|custom_connection|third_party_text|BBG000|Orca)\b/
    )
  })
})
