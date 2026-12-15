import { expect, it } from 'vitest'
import { desktopHandoffArguments } from '../window/activation/macos-desktop-handoff'
import { DeepLinkState } from './deep-link-state'

it('relays both share types through a desktop handoff using the current product scheme', () => {
  const deepLinks = new DeepLinkState()
  const links = ['loupist://skills/share/abc', 'loupist://bots/share/xyz']
  expect(deepLinks.capture(links)).toBe(true)
  const args = desktopHandoffArguments({
    deepLinks,
    pluginInstallLinks: { consume: () => null },
    osOpenedDocuments: { consume: () => [] }
  })
  expect(args).toEqual(links)
  const desktop = new DeepLinkState()
  expect(desktop.capture(args)).toBe(true)
  expect(desktop.consumeSkillShare()).toBe('abc')
  expect(desktop.consumeBotShare()).toBe('xyz')

  const offline = new DeepLinkState(undefined, false)
  expect(offline.accepts(links[0])).toBe(false)
  expect(offline.capture(args)).toBe(false)
  expect(offline.drainArguments()).toEqual([])
})
