import { mkdtempSync, rmSync } from 'node:fs'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { main } from '../index'
import { normalizeCommandPositionals, parseArgs, validateCommandAndFlags } from '../arguments/args'
import { dispatch } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'
import { PAIR_COMMAND_SPECS } from '../specs/pair'
import { addEnvironmentFromPairingCode, resolveEnvironment } from '../runtime/pairing/environments'
import { encodePairingOffer } from '../../shared/remote-runtime/pairing/pairing'
import {
  closeAdmittedEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../../shared/remote-runtime/host-store/runtime-environment-store-execution'

it('refuses pairing administration through a saved environment before opening a connection', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'orca-pair-authorization-'))
  const connect = vi.spyOn(Socket.prototype, 'connect').mockImplementation(() => {
    throw new Error('Unexpected connection')
  })
  try {
    useInlineEnvironmentStoreForCli()
    const saved = await addEnvironmentFromPairingCode(profile, {
      name: 'paired-server',
      pairingCode: encodePairingOffer({
        v: 2,
        endpoint: 'ws://127.0.0.1:1',
        deviceToken: 'test-device-token',
        publicKeyB64: Buffer.alloc(32).toString('base64'),
        scope: 'runtime'
      })
    })

    for (const command of [['devices'], ['revoke', 'test-device-id']]) {
      const argv = ['pair', ...command, '--environment', 'paired-server', '--json']
      await expect(main(argv, profile)).rejects.toThrow('native launch is unavailable')

      // Independently exercise the owner's authorization boundary below the disabled entry point.
      const parsed = normalizeCommandPositionals(PAIR_COMMAND_SPECS, parseArgs(argv))
      validateCommandAndFlags(PAIR_COMMAND_SPECS, parsed)
      const selected = await resolveEnvironment(profile, String(parsed.flags.get('environment')))
      expect(selected.id).toBe(saved.id)
      const client = new RuntimeClient(profile, undefined, null, selected.id)
      await expect(
        dispatch(parsed.commandPath, {
          client,
          flags: parsed.flags,
          cwd: profile,
          json: true
        })
      ).rejects.toMatchObject({
        code: 'forbidden',
        message: expect.stringContaining('in a shell on the server')
      })
    }
    expect(connect).not.toHaveBeenCalled()
  } finally {
    connect.mockRestore()
    await closeAdmittedEnvironmentStore()
    rmSync(profile, { recursive: true, force: true })
  }
})
