import { expect, test } from 'vitest'
import { Receipts } from '../receipts'
import { fixture } from './fixture.test-support'
import { ideaWatch } from './idea-watch'

// #142 shared dependencies and redelivery must admit only one review per transition.
test('shared dependencies and redelivery admit one review', async ({ onTestFinished }) => {
  const db = new Receipts(':memory:')
  onTestFinished(() => db.close())
  const { input, grant, host, reservations } = fixture()
  let parents = ['check']
  for (let i = 0; i < 127; i++) {
    const left = `left${i}`
    const right = `right${i}`
    for (const id of [left, right]) {
      input.computations.push({ id, requires: parents, support: [], counter: [] })
    }
    parents = [left, right]
  }
  input.computations[0].requires = parents
  for (let i = 0; i < 16; i++) {
    await ideaWatch(db, grant, input.head, host)
  }
  expect(reservations).toHaveLength(1)
})
