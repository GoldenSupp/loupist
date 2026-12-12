import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateCommandAndFlags } from '../arguments/args'
import { dispatch } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'
import { PAIR_COMMAND_SPECS } from '../specs/pair'

describe('mobile pairing is unavailable', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it.each([false, true])(
    'rejects mobile routes and unexpected phone offers without printing secrets (json=%s)',
    async (json) => {
      vi.stubEnv('ORCA_TERMINAL_HANDLE', undefined)
      const client = new RuntimeClient(process.cwd(), undefined, null, null)
      const output = vi.spyOn(console, 'log').mockImplementation(() => {})
      const call = vi.spyOn(client, 'call').mockResolvedValue({
        id: 'fixture',
        ok: true,
        result: { available: true, scope: 'mobile', pairingUrl: 'orca://pair?deviceToken=secret' },
        _meta: { runtimeId: 'fixture' }
      })
      const context = { client, cwd: process.cwd(), json }
      const flags = new Map([['target-host', 'prod-box']])
      expect(() =>
        validateCommandAndFlags(PAIR_COMMAND_SPECS, { commandPath: ['pair', 'mobile'], flags })
      ).toThrow('Unknown command')
      await expect(dispatch(['pair', 'mobile'], { ...context, flags })).rejects.toMatchObject({
        code: 'invalid_argument'
      })
      for (const flag of ['mobile', 'relay']) {
        await expect(
          dispatch(['pair'], { ...context, flags: new Map([[flag, true]]) })
        ).rejects.toMatchObject({
          code: 'invalid_argument',
          message: 'Mobile companion access is disabled in Loupist.'
        })
      }
      expect(call).not.toHaveBeenCalled()
      await expect(dispatch(['pair'], { ...context, flags: new Map() })).rejects.toMatchObject({
        code: 'invalid_argument',
        message: 'Mobile companion access is disabled in Loupist.'
      })
      expect(call).toHaveBeenCalledWith(
        'pairing.createOffer',
        expect.objectContaining({ scope: 'runtime', relay: false })
      )
      expect(output).not.toHaveBeenCalled()
    }
  )
})
