import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { decodePairingOffer } from '../../../../../shared/remote-runtime/pairing/pairing'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'
import { createDelegatedPhoneServerOffer } from './delegated-phone-server-offers'
import type { DeviceEntry } from './device-entry'
import { requestRuntimePairingOffer } from './pairing-offer-requests'

it('denies relayed phones and revokes chained runtime offers without widening loopback', async () => {
  const userDataPath = mkdtempSync(join(tmpdir(), 'delegated-phone-offer-'))
  const server = new OrcaRuntimeRpcServer({
    runtime: new OrcaRuntimeService(),
    userDataPath,
    enableWebSocket: true,
    wsPort: 0
  })
  try {
    await server.start()
    const registry = server.getDeviceRegistry()!
    const desktop = registry.addDevice('Desktop', 'runtime', 'this-computer')
    registry.updateLastSeen(desktop.deviceId)
    const legacyPhone: DeviceEntry = {
      deviceId: 'legacy-phone',
      name: 'Phone via Desktop',
      scope: 'mobile',
      parentDeviceId: desktop.deviceId,
      pairingReach: 'this-computer',
      pairedAt: 1,
      lastSeenAt: 2
    }
    expect(server['delegatedPhoneServerOffers'](legacyPhone)).toBeUndefined()
    const lanOnly = await createDelegatedPhoneServerOffer(
      server,
      legacyPhone,
      { connectionMode: 'local-only' },
      async () => null
    )
    expect(lanOnly).toMatchObject({ available: false, reason: 'no_route' })
    await expect(
      createDelegatedPhoneServerOffer(
        server,
        legacyPhone,
        { connectionMode: 'automatic' },
        async () => null
      )
    ).rejects.toThrow('Mobile companion access is disabled')
    expect(registry.listPendingDevices('mobile')).toEqual([])
    expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')

    const [relayed] = registry.upsertDelegatedMobileDevices(desktop, [
      { phoneKey: 'laptop', name: 'Laptop via Desktop', scope: 'runtime' }
    ])
    const chainedOffer = () =>
      requestRuntimePairingOffer(server, {
        address: '127.0.0.1',
        reach: 'this-computer',
        createdByDeviceId: relayed!.deviceId,
        offerTtlMs: 600_000
      })
    const offer = await chainedOffer()
    const pairedDeviceId = offer.available
      ? decodePairingOffer(offer.pairingUrl)?.pairedDeviceId
      : undefined
    const minted = registry.getDevice(pairedDeviceId ?? '')
    expect(minted).toMatchObject({
      scope: 'runtime',
      pairingReach: 'this-computer',
      createdByDeviceId: relayed!.deviceId
    })
    expect(server.revokeRuntimeAccess(desktop.deviceId)).toBe(true)
    expect(registry.getDevice(relayed!.deviceId)).toBeNull()
    expect(registry.getDevice(minted!.deviceId)).toBeNull()
    await expect(chainedOffer()).resolves.toMatchObject({ available: false, reason: 'revoked' })
    expect(registry.listDevices()).toEqual([])
    expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
  } finally {
    await server.stop()
    rmSync(userDataPath, { recursive: true, force: true })
  }
})
