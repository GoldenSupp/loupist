// Removing a desktop on disk (or by any path short of revokeRuntimeAccess) must also stop the
// clients it delegated: their rows can outlive it, so auth checks the parent.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeTreeSync } from '../../../../../shared/file-write/windows-transient-lock-removal'
import { DeviceRegistry } from './device-registry'
import { DEVICE_REGISTRY_FILENAME } from './mobile-pairing-files'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-device-registry-parent-'))
  vi.useFakeTimers({ toFake: ['performance'] })
})

afterEach(() => {
  vi.useRealTimers()
  removeTreeSync(dir)
})

function removeOnDisk(deviceId: string): void {
  const path = join(dir, DEVICE_REGISTRY_FILENAME)
  const rows: { deviceId: string }[] = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify(rows.filter((row) => row.deviceId !== deviceId)))
  // Another process's edit is seen once the registry's one-second stat window has passed.
  vi.advanceTimersByTime(1000)
}

function delegatedRegistry() {
  const registry = new DeviceRegistry(dir)
  const desktop = registry.addDevice('desktop', 'runtime')
  registry.updateLastSeen(desktop.deviceId)
  const [child] = registry.upsertDelegatedMobileDevices(desktop, [
    { phoneKey: 'desktop-1', name: 'Laptop', scope: 'runtime' }
  ])
  if (!child) {
    throw new Error('expected a delegated child')
  }
  const principal = {
    deviceId: child.deviceId,
    credentialRevision: child.credentialRevision ?? 0,
    deviceToken: child.token
  }
  return { registry, desktop, child, principal }
}

describe('delegated client auth follows its parent desktop', () => {
  it('refuses it once an admin removes the desktop on disk', () => {
    const { registry, desktop, child, principal } = delegatedRegistry()

    removeOnDisk(desktop.deviceId)

    expect(registry.validateToken(child.token)).toBeNull()
    expect(registry.resolveAuthenticatedPrincipal(principal)).toBeNull()
  })

  it('refuses a stored mobile fork both before and after removal of its bearer parent', () => {
    const parent = {
      deviceId: 'phone',
      name: 'Pixel',
      token: 'legacy-token',
      scope: 'mobile',
      pairedAt: 1,
      lastSeenAt: 2
    }
    const fork = {
      deviceId: 'fork',
      name: 'Migrated installation',
      scope: 'mobile',
      pairedAt: 1,
      lastSeenAt: 2,
      credentialKind: 'device-key',
      devicePublicKeyB64: Buffer.alloc(32, 1).toString('base64'),
      forkedFrom: parent.deviceId
    }
    writeFileSync(join(dir, DEVICE_REGISTRY_FILENAME), JSON.stringify([parent, fork]))
    const registry = new DeviceRegistry(dir)
    const refused = () => {
      expect(registry.getDevice(fork.deviceId)?.forkedFrom).toBe(parent.deviceId)
      expect(registry.lookupDeviceKey(fork.deviceId)).toEqual({ kind: 'refused' })
      expect(
        registry.resolveAuthenticatedPrincipal({ deviceId: fork.deviceId, credentialRevision: 0 })
      ).toBeNull()
    }
    refused()
    removeOnDisk(parent.deviceId)
    refused()
    expect(registry.getDevice(parent.deviceId)).toBeNull()
  })

  it('refuses a runtime fork and its delegated clients after the bearer parent disappears on disk', () => {
    const registry = new DeviceRegistry(dir)
    const parent = registry.addDevice('Parent', 'runtime')
    registry.updateLastSeen(parent.deviceId)
    const fork = registry.forkDeviceKey(
      parent.deviceId,
      Buffer.alloc(32, 1).toString('base64'),
      'Migrated installation'
    )
    const children = registry.upsertDelegatedMobileDevices(fork, [
      { phoneKey: 'laptop', name: 'Laptop', scope: 'runtime' }
    ])
    expect(children).toHaveLength(1)
    const principal = { deviceId: fork.deviceId, credentialRevision: 0 }
    expect(registry.lookupDeviceKey(fork.deviceId)).toMatchObject({ kind: 'found' })
    expect(registry.resolveAuthenticatedPrincipal(principal)?.deviceId).toBe(fork.deviceId)
    for (const child of children) {
      expect(registry.validateToken(child.token)?.deviceId).toBe(child.deviceId)
    }

    removeOnDisk(parent.deviceId)

    expect(registry.lookupDeviceKey(fork.deviceId)).toEqual({ kind: 'refused' })
    expect(registry.resolveAuthenticatedPrincipal(principal)).toBeNull()
    for (const child of children) {
      expect(registry.validateToken(child.token)).toBeNull()
      expect(
        registry.resolveAuthenticatedPrincipal({
          deviceId: child.deviceId,
          credentialRevision: 0,
          deviceToken: child.token
        })
      ).toBeNull()
    }
    expect(registry.getDevice(fork.deviceId)).not.toBeNull()
  })
})

describe('a delegated client row stored without its token', () => {
  it('gets a new token the client can sign in with, keeping its row', () => {
    const { desktop, child } = delegatedRegistry()
    const path = join(dir, DEVICE_REGISTRY_FILENAME)
    const rows: Record<string, unknown>[] = JSON.parse(readFileSync(path, 'utf8'))
    writeFileSync(
      path,
      JSON.stringify(
        rows.map((row) => {
          if (row.deviceId !== child.deviceId) {
            return row
          }
          // As a build that stored token hashes left it.
          const { token: _token, ...rest } = row
          return { ...rest, tokenHash: 'stored-hash', callerFingerprint: 'phone-fingerprint' }
        })
      )
    )
    const registry = new DeviceRegistry(dir)

    const [synced] = registry.upsertDelegatedMobileDevices(desktop, [
      { phoneKey: 'desktop-1', name: 'Laptop', scope: 'runtime' }
    ])

    expect(synced?.deviceId).toBe(child.deviceId)
    expect(typeof synced?.token).toBe('string')
    expect(synced?.credentialRevision).toBe(1)
    expect(synced?.callerFingerprint).toBe('phone-fingerprint')
    expect(registry.validateToken(synced!.token)?.deviceId).toBe(child.deviceId)
  })
})
