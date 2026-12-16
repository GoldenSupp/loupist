import { expect, it } from 'vitest'
import { createInvestmentState, workspaceActions, type InvestmentScope } from './investment-state'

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
