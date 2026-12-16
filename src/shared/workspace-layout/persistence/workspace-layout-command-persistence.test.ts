// Verify disk effects: legacy row ownership/revision, distinct tab/terminal IDs and dirty-draft refusal on preview replacement.

import { describe, expect, it } from 'vitest'
import '../../execution-host/execution-host'
import { applyLayoutCommand } from '../workspace-layout-commands'
import { asLoaded, build, testContext, WS } from '../commands/workspace-layout-command.test-fixture'
import { loadWorkspaceLayout } from './workspace-layout-load'
import type { WorkspaceLayoutModel } from '../workspace-layout-model'
import './workspace-layout-profile.test-fixture'
import { saveWorkspaceLayout } from './workspace-layout-save'
import './workspace-layout-session.test-fixture'

it('keeps a chart in its split through a layout save and reload', () => {
  const context = testContext()
  const { model } = build(context, [
    { type: 'createTerminalTab', workspace: WS, groupId: 'chat' },
    {
      type: 'openInvestmentTab',
      workspace: WS,
      tabId: 'chart-tab',
      entityId: '["investment-v2","local","project","project-1",null,"chart","NVDA","","",""]',
      groupId: 'chart-group',
      split: { besideGroupId: 'chat', direction: 'right' }
    }
  ])
  const saved = saveWorkspaceLayout(asLoaded(model))
  const restored = loadWorkspaceLayout('local', saved, context).layout.workspaces[WS]
  expect(restored?.tabs.find((tab) => tab.id === 'chart-tab')).toMatchObject({
    kind: 'investment',
    entityId: '["investment-v2","local","project","project-1",null,"chart","NVDA","","",""]'
  })
  expect(restored?.groups.find((group) => group.id === 'chart-group')?.tabOrder).toEqual([
    'chart-tab'
  ])
})

it('persists a portfolio book change in the same tab and refuses a stale selection', () => {
  const context = testContext()
  const portfolio = {
    type: 'openInvestmentTab',
    workspace: WS,
    tabId: 'portfolio-tab',
    entityId: '["investment","local","project","project-1",null,"portfolio"]'
  } as const
  const book = {
    ...portfolio,
    previousEntityId: portfolio.entityId,
    entityId:
      '["investment-v2","local","project","project-1",null,"portfolio","retirement","","selection",""]'
  }
  const { model } = build(context, [portfolio, book])
  const restored = loadWorkspaceLayout(
    'local',
    saveWorkspaceLayout(asLoaded(model)),
    context
  ).layout
  expect(restored.workspaces[WS]?.tabs).toMatchObject([
    { id: 'portfolio-tab', kind: 'investment', entityId: book.entityId }
  ])
  expect(applyLayoutCommand(restored, { ...book, entityId: portfolio.entityId }, context).ok).toBe(
    false
  )
})

describe('the legacy persistence record through commands', () => {
  it('advances the revision only for commands that change terminal panes', () => {
    const context = testContext()
    const { model, results } = build(context, [
      { type: 'createTerminalTab', workspace: WS },
      { type: 'createTerminalTab', workspace: WS }
    ])
    const revision = (next: WorkspaceLayoutModel) => next.legacy.topologyRevisionByRepoId
    expect(revision(model)).toEqual({ 'repo-1': 2 })
    const group = model.workspaces[WS]!.groups[0]!.id
    const tabId = results[0]!.tabId!
    const moved = build(
      context,
      [{ type: 'moveTab', workspace: WS, tabId, toGroupId: group, index: 1 }],
      model
    )
    expect(revision(moved.model)).toEqual({ 'repo-1': 2 })
    const leafId = results[0]!.leafId!
    const split = build(
      context,
      [{ type: 'splitPane', workspace: WS, tabId, leafId, direction: 'vertical' }],
      model
    )
    expect(revision(split.model)).toEqual({ 'repo-1': 3 })
  })
})

describe('preview replacement', () => {
  it('keeps a preview with an unsaved draft and opens beside it, refused as closeTabs refuses', () => {
    const context = testContext()
    const open = (fileId: string, dirtyTabIds?: string[]) => ({
      type: 'openEditorTab' as const,
      workspace: WS,
      fileId,
      contentType: 'editor' as const,
      preview: true,
      ...(dirtyTabIds ? { dirtyTabIds } : {})
    })
    const first = build(context, [open('/w/a.ts')])
    const previewId = first.results[0]!.tabId!
    const refused = applyLayoutCommand(first.model, open('/w/b.ts', [previewId]), context)
    expect(refused.ok && refused.result.refused).toEqual([
      { tabId: previewId, code: 'editor_tab_has_unsaved_draft' }
    ])
    expect(refused.ok && refused.model.workspaces[WS]!.tabs.map((tab) => tab.entityId)).toEqual([
      '/w/a.ts',
      '/w/b.ts'
    ])
    const clean = build(context, [open('/w/b.ts')], first.model)
    expect(clean.model.workspaces[WS]!.tabs.map((tab) => tab.entityId)).toEqual(['/w/b.ts'])
  })
})
