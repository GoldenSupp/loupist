import { expect, it } from 'vitest'
import { openPaperBook, paperCommand } from './paper-book'

it('limits manual approval to the issued review in the still-authorized paper session', () => {
  let allowed = true
  const book = openPaperBook(
    {
      kind: 'project',
      owner: 'owner',
      viewer: 'viewer',
      sessionId: 'local-chat',
      agent: 'codex',
      workspace: 'folder:owned',
      sessionTabId: 'chat',
      paneTabId: 'portfolio'
    },
    () => allowed,
    new AbortController().signal
  )!
  const grantId = book.source.current.grantId
  const entry = { name: 'Example', quantity: '9007199254740993.0100', unit: 'units' }
  const request = { action: 'review', grantId, revision: 0, entry } as const
  expect(paperCommand.safeParse({ ...request, entry: { ...entry, valuation: 1 } }).success).toBe(
    false
  )
  const first = book.run(request)!.proposal!
  const pending = book.run(request)!.proposal!
  const read = () => book.run({ action: 'read', grantId })
  expect(read()?.proposal).toBeNull()
  const confirm = (reviewId: string) => book.run({ action: 'confirm', grantId, reviewId })
  expect(confirm(first.reviewId)).toBeNull()
  expect(read()?.view.positions).toEqual([])
  const applied = confirm(pending.reviewId)
  expect(applied?.view.positions[0].holding).toMatchObject({
    assetId: null,
    valuation: null,
    quantity: { value: '9007199254740993.0100', scale: 4 }
  })
  expect(confirm(pending.reviewId)).toBeNull()
  const next = book.run({ ...request, revision: 1 })!.proposal!
  allowed = false
  expect(confirm(next.reviewId)).toBeNull()
  allowed = true
  expect(read()).toBeNull()
  expect(book.source.signal.aborted).toBe(true)
})
