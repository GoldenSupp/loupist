import '../dispatch/testing/unused-default-rpc-methods.test-fixture'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { pairedRuntimeConnectionFromOffer } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import { sendRemoteRuntimeRequestOnSocket } from '../../../../shared/remote-runtime/requests/remote-runtime-request-socket'
import { OrcaRuntimeService } from '../../orca-runtime'
import { STATUS_METHODS } from '../methods/host-management/status'
import { DEVICE_REGISTRY_FILENAME } from './pairing/mobile-pairing-files'
import {
  hasPendingMobileOfferRequiringRotation,
  reusablePairingOffer
} from './pairing/pairing-offer-expiry'
import {
  requestMobilePairingOffer,
  requestRuntimePairingOffer
} from './pairing/pairing-offer-requests'
import { OrcaRuntimeRpcServer } from './runtime-rpc'

const relayHostId = 'AbCdEf0123_-xyZ9'
const ownerIdentityKey = 'user\0profile\0org'

// Prior versions could leave pending mobile invites in a profile. Never issue one in this build.
function legacyInvite(
  deviceId: string,
  pairingReach: 'network' | 'relay',
  createdByDeviceId?: string
) {
  return {
    deviceId,
    scope: 'mobile',
    token: `synthetic-${deviceId}`,
    name: 'Old phone',
    pairedAt: Date.now(),
    lastSeenAt: 0,
    createdByDeviceId,
    pairingReach,
    relayBinding: { relayHostId, relayDeviceId: deviceId, ownerIdentityKey }
  }
}

function createServer(userDataPath: string): OrcaRuntimeRpcServer {
  return new OrcaRuntimeRpcServer({
    methods: STATUS_METHODS,
    runtime: new OrcaRuntimeService(),
    userDataPath,
    enableWebSocket: true,
    wsPort: 0
  })
}

function profile(invites: ReturnType<typeof legacyInvite>[] = []) {
  const userDataPath = mkdtempSync(join(tmpdir(), 'runtime-rpc-'))
  onTestFinished(() => rmSync(userDataPath, { recursive: true, force: true }))
  if (invites.length > 0) {
    writeFileSync(join(userDataPath, DEVICE_REGISTRY_FILENAME), JSON.stringify(invites), {
      mode: 0o600
    })
  }
  return userDataPath
}

describe('Relay pairing without a direct address', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-07T12:00:00Z'))
    onTestFinished(() => {
      vi.useRealTimers()
    })
  })

  it('keeps the listener on loopback through mobile denial, runtime authentication and relaunch', async () => {
    const userDataPath = profile()
    const server = createServer(userDataPath)
    await server.start()
    try {
      await expect(
        requestMobilePairingOffer(server, {
          localPath: false,
          offerTtlMs: 600_000
        })
      ).rejects.toThrow('Mobile companion access is disabled')
      expect(server.getDeviceRegistry()!.listPendingDevices('mobile')).toEqual([])
      const offer = await requestRuntimePairingOffer(server, {
        address: '127.0.0.1',
        reach: 'this-computer',
        offerTtlMs: 600_000
      })
      if (!offer.available) {
        throw new Error('Loopback pairing unavailable')
      }
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
      const code = parsePairingCode(offer.pairingUrl)
      if (!code) {
        throw new Error('Invalid pairing code')
      }
      expect(new URL(code.endpoint).hostname).toBe('127.0.0.1')
      await expect(
        sendRemoteRuntimeRequestOnSocket(
          pairedRuntimeConnectionFromOffer(code),
          'status.get',
          { probe: true },
          5_000
        )
      ).resolves.toMatchObject({ ok: true })
      expect(server.getDeviceRegistry()?.getDevice(offer.deviceId)).toMatchObject({
        lastSeenAt: Date.now(),
        pairingReach: 'this-computer'
      })
    } finally {
      await server.stop()
    }

    const relaunched = createServer(userDataPath)
    await relaunched.start()
    try {
      expect(new URL(relaunched.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
    } finally {
      await relaunched.stop()
    }
  })

  it('detects stale network reach across expiry policies and revokes the old invite locally', async () => {
    const network = legacyInvite('old-network', 'network')
    const expiring = { ...legacyInvite('expiring', 'relay'), offerExpiresAt: Date.now() + 600_000 }
    const server = createServer(profile([network, expiring]))
    await server.start()
    try {
      const registry = server.getDeviceRegistry()!
      const pending = registry.listPendingDevices('mobile')
      const reusable = reusablePairingOffer(pending, [], 600_000)
      expect(reusable?.deviceId).toBe(expiring.deviceId)
      expect(
        hasPendingMobileOfferRequiringRotation(pending, {
          connectionMode: 'automatic',
          hasReusablePending: reusable !== null,
          reach: 'relay'
        })
      ).toBe(true)
      server.discardPendingMobilePairingDevice(network.deviceId)
      expect(registry.getDevice(network.deviceId)).toBeNull()
      expect(registry.validateToken(network.token)).toBeNull()
      expect(registry.getDevice(expiring.deviceId)).not.toBeNull()
      expect(registry.validateToken(expiring.token)).toBeNull()
      expect(
        server
          .getRelayRevokeOutbox()
          .pendingFor(ownerIdentityKey, relayHostId)
          .map((item) => item.relayDeviceId)
      ).toEqual([network.deviceId])
      await expect(
        requestMobilePairingOffer(server, {
          address: '127.0.0.1',
          connectionMode: 'local-only',
          localPath: false
        })
      ).rejects.toThrow('Mobile companion access is disabled')
      expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
    } finally {
      await server.stop()
    }
  })

  it('isolates stale delegated reach from the owner’s pending invite', async () => {
    const owner = legacyInvite('owner', 'relay')
    const delegated = legacyInvite('delegated', 'network', 'old-parent')
    const server = createServer(profile([owner, delegated]))
    await server.start()
    try {
      const registry = server.getDeviceRegistry()!
      expect(
        hasPendingMobileOfferRequiringRotation(registry.listPendingDevices('mobile'), {
          connectionMode: 'automatic',
          hasReusablePending: true,
          reach: 'relay'
        })
      ).toBe(false)
      const pending = registry.listPendingDevices('mobile', delegated.createdByDeviceId)
      expect(pending.map((row) => row.deviceId)).toEqual([delegated.deviceId])
      expect(
        hasPendingMobileOfferRequiringRotation(pending, {
          connectionMode: 'automatic',
          hasReusablePending: true,
          reach: 'this-computer',
          createdByDeviceId: delegated.createdByDeviceId
        })
      ).toBe(true)
      await expect(
        server.createMobilePairingOffer({
          createdByDeviceId: delegated.createdByDeviceId,
          exposure: 'as-bound',
          reach: 'this-computer',
          offerTtlMs: 600_000
        })
      ).rejects.toThrow('Mobile companion access is disabled')
      server.discardPendingMobilePairingDevice(delegated.deviceId)
      expect(registry.getDevice(delegated.deviceId)).toBeNull()
      expect(registry.getDevice(owner.deviceId)).not.toBeNull()
      expect(registry.validateToken(owner.token)).toBeNull()
      expect(
        server
          .getRelayRevokeOutbox()
          .pendingFor(ownerIdentityKey, relayHostId)
          .map((item) => item.relayDeviceId)
      ).toEqual([delegated.deviceId])
      expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
    } finally {
      await server.stop()
    }
  })
})
