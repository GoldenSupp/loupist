import { expect, it } from 'vitest'
import type { GraphDestination } from './graph/desktop'
import { watchlistScope, worldDestination } from './investment-storage'

it('keeps journals across chat changes and separates owners, profiles, installations and views', () => {
  const scope: GraphDestination = {
    host: 'local',
    viewer: 'viewer',
    kind: 'project',
    owner: 'project',
    workspace: 'one',
    sessionId: 'chat-a',
    view: 'world'
  }
  const world = (route: Parameters<typeof worldDestination>[3]) =>
    worldDestination('installation', 'profile', 'viewer', route)
  const next = { ...scope, sessionId: 'chat-b', workspace: 'two', epoch: 'new' }
  expect(world(next)).toBe(world(scope))
  expect(world({ ...scope, owner: 'other' })).not.toBe(world(scope))
  expect(world({ ...scope, view: 'lens' })).not.toBe(world(scope))
  const profile = { id: 'profile', createdAt: 1 }
  const owner = { id: 'project', createdAt: 2 }
  expect(() => world({ ...scope, owner: '' })).toThrow('denied')
  expect(() => watchlistScope('installation', profile, 'project', { ...owner, id: '' })).toThrow(
    'denied'
  )
  const original = { ...owner, sessionId: 'chat-a', epoch: 1 }
  const switched = { ...owner, sessionId: 'chat-b', epoch: 2 }
  const watch = watchlistScope('installation', profile, 'project', original)
  expect(watchlistScope('installation', profile, 'project', switched)).toBe(watch)
  expect(watchlistScope('other', profile, 'project', owner)).not.toBe(watch)
  expect(watchlistScope('installation', { ...profile, createdAt: 2 }, 'project', owner)).not.toBe(
    watch
  )
  expect(watchlistScope('installation', profile, 'bot', owner)).not.toBe(watch)
  expect(watchlistScope('installation', profile, 'project', { ...owner, createdAt: 3 })).not.toBe(
    watch
  )
})
