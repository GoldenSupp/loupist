import { describe, expect, it } from 'vitest'
import {
  parsePluginInstallLink,
  pluginInstallLinkFromArguments
} from '../../../../../shared/plugins/catalog/plugin-install-link'
import { pastedPluginKey } from './plugin-public-catalog'

const official = {
  id: 'one',
  source: {
    kind: 'git' as const,
    url: 'https://github.com/stablyai/orca-plugins.git',
    ref: 'main'
  }
}
const community = {
  id: 'two',
  source: {
    kind: 'git' as const,
    url: 'https://github.com/stablyai/orca-community-plugins.git',
    ref: 'main'
  }
}
const entries = [
  { pluginKey: 'stablyai.sample', catalogIds: ['one'], installed: null },
  { pluginKey: 'example.sample', catalogIds: ['two'], installed: null }
]
const resolve = (input: string) => pastedPluginKey(input, entries, [official, community])

describe('manual public plugin selection', () => {
  it('accepts a legacy link only at the paste boundary', () => {
    const legacy = 'orca://plugins/example.sample?catalog=community'
    const native = 'loupist://plugins/example.sample?catalog=community'
    expect(resolve(legacy)).toBe('example.sample')
    expect(resolve(native)).toBe('example.sample')
    expect(resolve('loupist-aie://plugins/example.sample?catalog=community')).toBe('example.sample')
    expect(
      resolve(
        'orca://plugins/example.sample?catalog=https://github.com/stablyai/orca-community-plugins.git'
      )
    ).toBe('example.sample')
    expect(resolve(' example.sample ')).toBe('example.sample')
    expect(resolve('orca://plugins/stablyai.sample')).toBe('stablyai.sample')
    expect(parsePluginInstallLink(legacy)).toBeNull()
    expect(pluginInstallLinkFromArguments([legacy, 'example.sample', native])).toBe(native)
  })

  it('rejects malformed or ambiguous input before URL normalization or source selection', () => {
    for (const input of [
      'orca://plugins/example.sample',
      'orca://plugins/unknown.sample?catalog=community',
      'orca://plugins/stablyai.sample?catalog=community',
      'orca://plugins/x/%2e%2e/stablyai.sample',
      'orca://user@plugins/stablyai.sample',
      'orca://plugins/stablyai.sample?catalog=official&catalog=official',
      'orca://plugins/stablyai.sample?catalog=https://github.com/stablyai/x/orca-plugins.git',
      'orca://plugins/stablyai.sample?catalog=ssh://git@example.invalid/repo',
      'orca://plugins/stablyai.sample?catalog=https://user@example.invalid/repo',
      'orca://plugins/stablyai.sample?extra=1',
      'orca://plugins/stablyai.sample#',
      'example.sample\nexample.sample',
      'orca://plugins/stablyai.sample'.padEnd(2049)
    ]) {
      expect(resolve(input)).toBeNull()
    }
  })

  it('never selects a duplicate ID, a different ref or a private listing', () => {
    const key = 'example.sample'
    expect(pastedPluginKey(key, [...entries, ...entries], [community])).toBeNull()
    expect(
      pastedPluginKey(
        key,
        [{ pluginKey: key, catalogIds: ['two', 'one'], installed: null }],
        [official, community]
      )
    ).toBeNull()
    for (const change of [{ ref: 'other' }, { url: 'https://example.invalid/custom.git' }]) {
      const source = { ...community.source, ...change }
      expect(pastedPluginKey(key, entries, [{ id: 'two', source }])).toBeNull()
    }
  })
})
