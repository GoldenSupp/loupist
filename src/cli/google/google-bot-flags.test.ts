import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { GOOGLE_BOT_ACCOUNTS_RUNTIME_CAPABILITY } from '../../shared/google/google-connect-types'
import type { HandlerContext } from '../dispatch/dispatch'
import { GOOGLE_HANDLERS } from './google'

// google.bot.set's params on a host from before account choice (v1.4.273): a list is dropped.
const OlderHostParams = z.object({ botId: z.string(), on: z.boolean() })

function run(
  flags: Record<string, string | boolean>,
  host: { capabilities: string[]; older?: boolean } = {
    capabilities: [GOOGLE_BOT_ACCOUNTS_RUNTIME_CAPABILITY]
  }
) {
  let saved: Record<string, unknown> | undefined
  const call = async (method: string, params?: Record<string, unknown>) => {
    if (method === 'bots.list') {
      return { result: { bots: [{ id: 'scout', name: 'Scout' }] } }
    }
    if (method === 'status.get') {
      return { result: { machineName: 'old-mac', capabilities: host.capabilities } }
    }
    if (method !== 'google.bot.set') {
      throw new Error(`Unexpected method ${method}`)
    }
    saved = host.older ? OlderHostParams.parse(params) : (params ?? {})
    return {
      result: {
        bot: {
          name: 'Scout',
          google: params?.on === true,
          ...(saved.accounts ? { accounts: saved.accounts } : {})
        }
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only these fields.
  const ctx = {
    flags: new Map(Object.entries({ bot: 'Scout', ...flags })),
    client: { call },
    json: true
  } as unknown as HandlerContext
  return { done: GOOGLE_HANDLERS['google bot']!(ctx), saved: () => saved }
}

describe('loupist google bot', () => {
  it('sends --accounts as a list with Google on, and --on/--off without one', async () => {
    const accounts = run({ accounts: ' Me@Work.com,me@gmail.com,me@work.com ' })
    await accounts.done
    expect(accounts.saved()).toEqual({
      botId: 'scout',
      on: true,
      accounts: ['me@work.com', 'me@gmail.com']
    })
    const on = run({ on: true })
    await on.done
    expect(on.saved()).toEqual({
      botId: 'scout',
      on: true,
      allAccounts: true
    })
    const off = run({ off: true })
    await off.done
    expect(off.saved()).toEqual({ botId: 'scout', on: false })
  })

  it('never sends --accounts to a host that would drop the list', async () => {
    const older = run({ accounts: 'me@work.com' }, { capabilities: [], older: true })
    await expect(older.done).rejects.toMatchObject({ code: 'incompatible_runtime' })
    expect(older.saved()).toBeUndefined()
    // On/off still works there.
    await run({ on: true }, { capabilities: [], older: true }).done
    // A host that claims account choice but drops the list fails loudly.
    const dropped = run(
      { accounts: 'me@work.com' },
      { capabilities: [GOOGLE_BOT_ACCOUNTS_RUNTIME_CAPABILITY], older: true }
    )
    await expect(dropped.done).rejects.toMatchObject({ code: 'incompatible_runtime' })
    expect(dropped.saved()).toEqual({ botId: 'scout', on: true })
  })

  it('takes exactly one of --on, --off and --accounts, and only emails', async () => {
    const cases: Record<string, string | boolean>[] = [
      { on: true, accounts: 'me@work.com' },
      {},
      { accounts: 'me@work.com,scout' },
      { accounts: '' },
      { on: true, accounts: '' }
    ]
    for (const flags of cases) {
      const invalid = run(flags)
      await expect(invalid.done).rejects.toMatchObject({ code: 'invalid_argument' })
      expect(invalid.saved()).toBeUndefined()
    }
  })
})
