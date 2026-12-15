import { expect, it } from 'vitest'
import { signInOfferReply } from './bot-connector-offer'
import { botConnectorServices } from './bot-connectors-view'

it('keeps direct tools independent of relay grants on an unprovisioned Loupist host', () => {
  const bot = { slack: null, linear: null, github: {}, google: false }
  const services = botConnectorServices(bot, { gh: 'signed-in', linear: true })
  expect(services.map(({ source, signedIn, wakes }) => ({ source, signedIn, wakes }))).toEqual([
    { source: 'github', signedIn: true, wakes: false },
    { source: 'linear', signedIn: true, wakes: false },
    { source: 'slack', signedIn: false, wakes: false }
  ])
  expect(signInOfferReply(bot, 'github', undefined)?.offered).toBe(false)
  expect(signInOfferReply(bot, 'slack', undefined)?.offered).toBe(false)
  expect(signInOfferReply(bot, 'google', undefined)).toBeNull()
})
