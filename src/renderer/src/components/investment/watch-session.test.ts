import { expect, it } from 'vitest'
import type { AssetReply } from '../../../../shared/desktop-assets'
import { openWatchSession, type WatchSession, type WatchState } from './watch-session'

const target = {
  paneTabId: 'watch',
  sessionTabId: 'chat',
  sessionId: 'conversation',
  agent: 'codex',
  viewer: 'local',
  kind: 'project' as const,
  owner: 'test',
  workspace: 'workspace'
}
const list = {
  action: 'list' as const,
  grantId: 'grant',
  entries: [],
  cursor: 0,
  revision: 0,
  objectRef: { kind: 'watchlist' as const, id: 'scope' },
  requestId: 'open'
}

it('does not expose a private list when revocation beats the open reply', async () => {
  const opening = Promise.withResolvers<AssetReply>()
  const states: WatchState[] = []
  const closed = Promise.withResolvers<void>()
  const events = new Set<(id: string) => void>()
  openWatchSession(
    {
      async request(command) {
        return command.action === 'open' ? opening.promise : null
      },
      onChanged: () => () => {},
      onRevoked(listener) {
        events.add(listener)
        return () => events.delete(listener)
      }
    },
    target,
    () => true,
    () => () => {},
    (state) => {
      states.push(state)
      if (state === 'denied') {
        closed.resolve()
      }
    }
  )
  events.forEach((revoke) => revoke('grant'))
  opening.resolve(list)
  await closed.promise
  expect(states).toEqual(['opening', 'denied'])
  expect(events.size).toBe(0)
})

it('drops a late saved list and candidate matches when the current workspace changes', async () => {
  const saving = Promise.withResolvers<AssetReply>()
  const searching = Promise.withResolvers<AssetReply>()
  const opened = Promise.withResolvers<WatchSession>()
  const states: WatchState[] = []
  let current = true
  openWatchSession(
    {
      async request(command) {
        switch (command.action) {
          case 'open':
            return list
          case 'save':
            return saving.promise
          case 'search':
            return searching.promise
          case 'cancelOpen':
          case 'close':
          case 'read':
          case 'remove':
          case 'reuse':
            return null
        }
      },
      onChanged: () => () => {},
      onRevoked: () => () => {}
    },
    target,
    () => current,
    () => () => {},
    (state) => {
      states.push(state)
      if (typeof state === 'object') {
        opened.resolve(state.session)
      }
    }
  )
  const session = await opened.promise
  const entry = { name: 'local', market: '', currency: '' }
  const search = session.search('local')
  const save = session.save(entry)
  current = false
  saving.resolve({ ...list, entries: [{ id: 'one', asset: entry, status: 'manual' }] })
  searching.resolve({ action: 'matches', grantId: 'grant', matches: [] })
  expect(await save).toBe('closed')
  expect(await search).toBeNull()
  expect(states).toEqual(['opening', { entries: [], session }, 'denied'])
})

it('requires reconciliation after an ambiguous save and drops the read if the grant ends', async () => {
  const opened = Promise.withResolvers<WatchSession>()
  const read = Promise.withResolvers<AssetReply>()
  const states: WatchState[] = []
  const entry = { name: 'SHOP', market: 'private', currency: '' }
  let confirmed = false
  const close = openWatchSession(
    {
      async request(command) {
        if (command.action === 'open') {
          return list
        }
        if (command.action === 'read') {
          return read.promise
        }
        if (command.action === 'save') {
          if (confirmed) {
            return list
          }
          confirmed = true
          return { action: 'unavailable', grantId: 'grant' }
        }
        return null
      },
      onChanged: () => () => {},
      onRevoked: () => () => {}
    },
    target,
    () => true,
    () => () => {},
    (state) => {
      states.push(state)
      if (typeof state === 'object') {
        opened.resolve(state.session)
      }
    }
  )
  const session = await opened.promise
  expect(await session.save(entry, 'chosen')).toBe('unavailable')
  expect(await session.save(entry)).toBe('unavailable')
  const pending = session.refresh()
  close()
  read.resolve({ ...list, entries: [{ id: 'one', asset: entry, status: 'manual' }] })
  expect(await pending).toBe('closed')
  expect(states).toEqual(['opening', { entries: [], session }, 'denied'])
})
