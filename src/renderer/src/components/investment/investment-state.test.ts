import { expect, it } from 'vitest'
import {
  createInvestmentState,
  workspaceKey,
  workspaceActions,
  type InvestmentScope
} from './investment-state'

const project: InvestmentScope = {
  viewer: 'viewer',
  kind: 'project',
  owner: 'one',
  host: 'local',
  workspace: 'first'
}

it('removes only the selected watchlist entry even when the same asset is added repeatedly', () => {
  const book = createInvestmentState()
  const work = workspaceActions(book, project)
  const asset = { name: 'ABC', market: 'X', currency: 'USD' }
  for (let i = 0; i < 3; i++) {
    work.update({ asset })
    work.addAsset()
  }
  const [first, middle, last] = book.getState().assets
  work.removeAsset(middle.id)
  expect(book.getState().assets).toEqual([first, last])
  work.removeAsset(first.id)
  expect(book.getState().assets).toEqual([last])
})

it('publishes only reviewed definitions and rejects a sibling workspace’s stale proposal', () => {
  const book = createInvestmentState()
  const sibling = { ...project, workspace: 'second' }
  const first = workspaceActions(book, project)
  const second = workspaceActions(book, sibling)
  const draft = (scope: InvestmentScope) =>
    book.getState().workspaces.get(workspaceKey(scope))!.drafts.get('session')!
  first.begin('session')
  first.edit('session', {
    goal: 'private aim',
    excerpt: 'private excerpt',
    proposal: {
      world: { enabled: true, text: 'public definition' },
      lens: { enabled: false, text: 'excluded' },
      custom: { enabled: false, text: '' },
      customName: ''
    }
  })
  first.review('session')
  second.begin('session')
  second.review('session')
  const stale = draft(sibling)
  const approved = draft(project)
  expect(first.apply('session', approved)).toBe(true)
  expect(second.apply('session', stale)).toBe(false)
  expect(first.apply('session', approved)).toBe(false)
  expect(book.getState().history).toEqual([
    {
      world: { enabled: true, text: 'public definition' },
      lens: { enabled: false, text: '' },
      custom: { enabled: false, text: '' },
      customName: ''
    }
  ])
  expect(draft(sibling).goal).toBe('')
  expect(draft(project)).toMatchObject({
    goal: 'private aim',
    excerpt: 'private excerpt',
    review: undefined
  })
})

it('requires a live scope and session grant and revokes pending evidence without losing authored text', () => {
  const book = createInvestmentState()
  const work = workspaceActions(book, project)
  const controller = new AbortController()
  const citation = {
    sourceId: 'vault-id',
    objectId: 'note-id',
    source: 'vault',
    object: 'note',
    revision: 'sha',
    location: '4-7',
    excerpt: 'private note'
  }
  const grant = {
    id: 'grant',
    workspaceKey: workspaceKey(project),
    sessionId: 'a',
    signal: controller.signal,
    citation
  }
  const ref = { citation, grantId: grant.id }
  for (const other of [
    { viewer: 'other' },
    { workspace: 'second' },
    { kind: 'bot' as const },
    { host: 'runtime:second' as const },
    { instance: 'new' }
  ]) {
    workspaceActions(book, { ...project, ...other }).grant(grant)
  }
  expect(book.getState().workspaces.size).toBe(0)
  const read = () => book.getState().workspaces.get(workspaceKey(project))!
  work.cite('b', { citation })
  expect(read()).toBeUndefined()
  work.grant(grant)
  work.cite('b', ref)
  expect(read().drafts.size).toBe(0)
  work.begin('a')
  work.edit('a', { goal: 'keep' })
  work.cite('a', ref)
  work.review('a')
  const reviewed = read().drafts.get('a')!
  expect(reviewed.references).toEqual([ref])
  expect(reviewed.review).toBeDefined()
  controller.abort()
  work.cite('a', ref)
  expect(work.apply('a', reviewed)).toBe(false)
  expect(read().drafts.get('a')).toMatchObject({ goal: 'keep', references: [], review: undefined })
  expect(read().grants.size).toBe(0)
})
