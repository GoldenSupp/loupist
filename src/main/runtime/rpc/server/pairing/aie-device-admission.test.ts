import { expect, it } from 'vitest'
import {
  findPrincipalDevice,
  findTokenDevice,
  lookupDeviceKeyRow,
  type DeviceEntry
} from './device-entry'

it('refuses stored phone credentials and their descendants without invalidating desktop credentials', () => {
  const phone: DeviceEntry = {
    scope: 'mobile',
    deviceId: 'phone',
    name: 'phone',
    token: 'phone-token',
    pairedAt: 1,
    lastSeenAt: 2
  }
  const desktop: DeviceEntry = {
    ...phone,
    scope: 'runtime',
    deviceId: 'desktop',
    token: 'desktop-token'
  }
  const key: DeviceEntry = {
    scope: 'mobile',
    deviceId: 'key',
    name: 'key',
    pairedAt: 1,
    lastSeenAt: 2,
    credentialKind: 'device-key',
    devicePublicKeyB64: 'fixture'
  }
  const devices = [phone, desktop, key]
  expect(findTokenDevice(devices, 'phone-token')).toBeNull()
  expect(findPrincipalDevice(devices, { deviceId: 'key', credentialRevision: 0 })).toBeNull()
  expect(lookupDeviceKeyRow(key, devices).kind).toBe('refused')
  expect(lookupDeviceKeyRow({ ...key, scope: 'runtime', forkedFrom: 'phone' }, devices).kind).toBe(
    'refused'
  )
  expect(findTokenDevice(devices, 'desktop-token')).toBe(desktop)
  expect(
    lookupDeviceKeyRow({ ...key, scope: 'runtime', parentDeviceId: 'desktop' }, devices).kind
  ).toBe('found')
})
