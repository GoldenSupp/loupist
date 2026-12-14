import { describe, expect, it, vi } from 'vitest'
import type { Context } from './investment-context'
import { buildWorkspaceTreeRows } from './workspace-object-tree-rows'
import { EMPTY_CHART_OBJECT_ID } from './workspace-object-ref'
import { SAMPLE_SERIES_META } from './sample-research-data'

const TEST_SCOPE: Context = {
  viewer: JSON.stringify(['p1', null, null, null]),
  host: 'local',
  kind: 'project',
  owner: JSON.stringify(['folder', 'research-1']),
  workspace: 'folder:research-1',
  title: 'My Research',
  workspaceName: 'My Research',
  hostName: 'This Mac'
}

const t = (key: string) => key

describe('buildWorkspaceTreeRows', () => {
  it('never injects LUMA on a blank workspace and opens the empty chart placeholder', () => {
    const openRef = vi.fn()
    const rows = buildWorkspaceTreeRows({
      t,
      scope: TEST_SCOPE,
      current: undefined,
      active: undefined,
      sessions: [],
      chartItems: [],
      assetCount: 0,
      sampleEnabled: false,
      expandedSections: {
        sessions: true,
        charts: true,
        knowledge: true,
        assets: true,
        automations: true
      },
      toggleSection: vi.fn(),
      openRef,
      openSession: vi.fn(),
      openAutomations: vi.fn()
    })

    expect(rows.some((row) => row.id.includes('LUMA') || row.label.includes('LUMA'))).toBe(false)
    const chartsRow = rows.find((row) => row.id === 'charts')
    expect(chartsRow).toBeDefined()
    expect(chartsRow?.meta).toBeUndefined()
    chartsRow?.onOpen()
    expect(openRef).toHaveBeenCalledWith({
      kind: 'chart',
      objectId: EMPTY_CHART_OBJECT_ID,
      label: 'investment.tree.charts'
    })
  })

  it('never injects LUMA when a real CSV chart exists with sample mode disabled', () => {
    const openRef = vi.fn()
    const rows = buildWorkspaceTreeRows({
      t,
      scope: TEST_SCOPE,
      current: undefined,
      active: undefined,
      sessions: [],
      chartItems: [{ symbol: 'NVDA-CSV', label: 'NVDA-CSV' }],
      assetCount: 0,
      sampleEnabled: false,
      expandedSections: {
        sessions: true,
        charts: true,
        knowledge: true,
        assets: true,
        automations: true
      },
      toggleSection: vi.fn(),
      openRef,
      openSession: vi.fn(),
      openAutomations: vi.fn()
    })

    expect(rows.some((row) => row.id.includes('LUMA') || row.label.includes('LUMA'))).toBe(false)
    const csvRow = rows.find((row) => row.id === 'chart:NVDA-CSV')
    expect(csvRow).toBeDefined()
    expect(csvRow?.delta).toBeUndefined()
    const chartsRow = rows.find((row) => row.id === 'charts')
    chartsRow?.onOpen()
    expect(openRef).toHaveBeenCalledWith({
      kind: 'chart',
      objectId: 'NVDA-CSV',
      label: 'NVDA-CSV'
    })
  })

  it('includes LUMA and its sample delta only when sample mode is explicitly enabled', () => {
    const openRef = vi.fn()
    const rows = buildWorkspaceTreeRows({
      t,
      scope: TEST_SCOPE,
      current: undefined,
      active: undefined,
      sessions: [],
      chartItems: [{ symbol: SAMPLE_SERIES_META.symbol, label: 'LUMA · XNAS' }],
      assetCount: 0,
      sampleEnabled: true,
      expandedSections: {
        sessions: true,
        charts: true,
        knowledge: true,
        assets: true,
        automations: true
      },
      toggleSection: vi.fn(),
      openRef,
      openSession: vi.fn(),
      openAutomations: vi.fn()
    })

    const lumaRow = rows.find((row) => row.id === `chart:${SAMPLE_SERIES_META.symbol}`)
    expect(lumaRow).toBeDefined()
    expect(lumaRow?.delta).toEqual({ text: '+8.58%', positive: true })
  })

  it('shows real entity count or undefined for knowledge instead of sub-tab count', () => {
    const base = {
      t,
      scope: TEST_SCOPE,
      current: undefined,
      active: undefined,
      sessions: [],
      chartItems: [],
      assetCount: 0,
      sampleEnabled: false,
      expandedSections: {
        sessions: true,
        charts: true,
        knowledge: true,
        assets: true,
        automations: true
      },
      toggleSection: vi.fn(),
      openRef: vi.fn(),
      openSession: vi.fn(),
      openAutomations: vi.fn()
    }
    expect(buildWorkspaceTreeRows(base).find((row) => row.id === 'knowledge')?.meta).toBeUndefined()
    expect(
      buildWorkspaceTreeRows({ ...base, knowledgeEntityCount: 14 }).find(
        (row) => row.id === 'knowledge'
      )?.meta
    ).toBe('14')
    expect(
      buildWorkspaceTreeRows({ ...base, sampleEnabled: true }).find((row) => row.id === 'knowledge')
        ?.meta
    ).toBe('investment.tree.worldSampleNodes')
    expect(
      buildWorkspaceTreeRows({ ...base, sampleEnabled: true, knowledgeEntityCount: 7 }).find(
        (row) => row.id === 'knowledge'
      )?.meta
    ).toBe('7')
    expect(
      buildWorkspaceTreeRows({ ...base, sampleEnabled: true }).find((row) => row.id === 'watchlist')
        ?.meta
    ).toBeUndefined()
  })
})
