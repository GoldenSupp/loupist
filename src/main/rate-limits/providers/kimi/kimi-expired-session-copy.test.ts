import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KimiHomeResolution } from '../../../kimi/kimi-runtime-home'
import { createOrcaI18n, type OrcaI18n } from '../../../../shared/i18n/orca-i18n-instance'
import {
  formatRateLimitUserFacingError,
  getKnownRateLimitErrorKey
} from '../../../../shared/agent-usage/status-copy/rate-limit-user-facing-error'
import {
  formatKimiSessionExpired,
  getProviderUsageErrorMessage
} from '../../../../shared/agent-usage/status-copy/usage-error-copy'
import { resolveKimiCodeRuntimeAuth } from '../../../kimi/kimi-code-runtime-auth'
import { fetchKimiRateLimits } from './kimi-fetcher'

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock('../../../network/http-client', () => ({
  getMainHttpClient: () => ({ fetch: fetchMock })
}))

function readCatalog(locale: string): Record<string, unknown> {
  const url = new URL(`../../../../renderer/src/i18n/locales/${locale}.json`, import.meta.url)
  return JSON.parse(readFileSync(url, 'utf8'))
}

async function translatorFor(
  englishResources: Record<string, unknown>,
  locale?: string
): Promise<OrcaI18n['translate']> {
  const orca = createOrcaI18n({
    englishResources,
    loadCatalog: (language) =>
      language === locale ? Promise.resolve(readCatalog(language)) : undefined
  })
  if (locale) {
    await orca.i18n.changeLanguage(locale)
  }
  return orca.translate
}

let kimiHome: string

beforeEach(() => {
  kimiHome = mkdtempSync(join(tmpdir(), 'orca-kimi-expired-'))
  mkdirSync(join(kimiHome, 'credentials'))
  // Expired token: the fetcher must stop before any usage request.
  writeFileSync(
    join(kimiHome, 'credentials', 'kimi-code.json'),
    JSON.stringify({ access_token: 'expired', expires_at: 1 })
  )
  for (const name of ['KIMI_CODE_BASE_URL', 'KIMI_CODE_OAUTH_HOST', 'KIMI_OAUTH_HOST']) {
    vi.stubEnv(name, undefined)
  }
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(kimiHome, { recursive: true, force: true })
})

describe('Kimi expired-session shared usage copy', () => {
  it.each([
    ['host', null, 'kimiSessionExpiredLocal'],
    ['wsl', 'Ubuntu-24.04', 'kimiSessionExpiredWsl'],
    ['wsl', 'Ubuntu (Work)', 'kimiSessionExpiredWsl'],
    ['wsl', null, 'kimiSessionExpiredWslDefault']
  ] as const)('keeps the session location for %s %s', async (runtime, wslDistro, key) => {
    const home: KimiHomeResolution = { runtime, wslDistro, path: kimiHome }
    const result = await fetchKimiRateLimits({ home })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.status).toBe('error')
    expect(result.usageMetadata?.failureKind).toBe('delegated-refresh-required')

    expect(getKnownRateLimitErrorKey(result.error)).toBe(`auto.lib.rateLimits.errors.${key}`)
    const zh = await translatorFor(readCatalog('en'), 'zh')
    const localized = getProviderUsageErrorMessage(result, zh)
    expect(localized).toBe(formatKimiSessionExpired(result, zh))
    expect(localized).not.toBe(result.error)
    if (wslDistro) {
      expect(localized).toContain(wslDistro)
    }
  })

  it('shared copy keeps generic text for other Kimi errors and raw text for unknown phrases', async () => {
    const t = await translatorFor(readCatalog('en'))
    const unknown = 'Kimi session expired — run kimi somewhere else, then retry usage.'
    const delegated = { failureKind: 'delegated-refresh-required' }
    expect(
      getProviderUsageErrorMessage(
        { provider: 'kimi', error: unknown, usageMetadata: delegated },
        t
      )
    ).toBe(t('auto.components.status.bar.tooltip.a37e8c15d4', ''))
    expect(formatKimiSessionExpired({ provider: 'kimi', error: unknown }, t)).toBeNull()
    expect(
      formatKimiSessionExpired(
        { provider: 'kimi', error: 'Kimi usage request failed (HTTP 500)' },
        t
      )
    ).toBeNull()
    expect(formatRateLimitUserFacingError(unknown, t)).toBe(unknown)
  })

  it('ignores blank KIMI_CODE_BASE_URL/KIMI_CODE_OAUTH_HOST overrides when resolving credentials', () => {
    expect(
      resolveKimiCodeRuntimeAuth(
        '[providers."managed:kimi-code"]\nbase_url = "https://api.kimi.com/coding/v1/"\n',
        { KIMI_CODE_BASE_URL: '   ', KIMI_CODE_OAUTH_HOST: '' }
      )
    ).toEqual({
      tokenName: 'kimi-code',
      usageUrl: 'https://api.kimi.com/coding/v1/usages'
    })
  })
})
