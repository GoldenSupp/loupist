import { expect, it } from 'vitest'
import { storeManifest } from './package-windows-msix.mjs'

it('maps stable desktop versions to the existing x64 Store identity, reserving revision zero', () => {
  const xml = storeManifest('0.3.0')
  expect(xml).toContain(
    'Name="JunhoYoon.Loupist" Publisher="CN=9E1DEEF2-F876-491D-8170-F745F6A833EA"'
  )
  expect(xml).toContain('ProcessorArchitecture="x64" Version="0.3.0.0"')
  expect(xml).toContain('Executable="Loupist.exe"')
  expect(xml).toContain('<uap:Protocol Name="loupist"')
  expect(storeManifest('0.3.12')).toContain('Version="0.3.12.0"')
  for (const version of ['0.0.0', '0.3.0-rc.1', '0.03.1', '0.3.65536', '1.0.0.1']) {
    expect(() => storeManifest(version)).toThrow()
  }
})
