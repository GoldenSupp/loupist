import { afterEach, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { formatCliUserFacingDetail } from './cli-user-facing-detail'

describe('formatCliUserFacingDetail', () => {
  afterEach(async () => {
    await setRendererUiLanguage('en')
  })

  it('localizes server-managed, AppImage, and WSL status details', async () => {
    await setRendererUiLanguage('zh-Hant')

    expect(
      formatCliUserFacingDetail(
        'CLI registration is managed on the Orca server, not in the web browser.'
      )
    ).toContain('Loupist')
    const path = '/opt/Orca Tools/bin/orca'
    for (const product of ['Loupist', 'Orca']) {
      const text = formatCliUserFacingDetail(
        `${path} does not point to the current ${product} AppImage payload.`
      )
      expect(text).toBe(`${path} 未指向目前的 Loupist AppImage 內容。`)
    }
    expect(
      formatCliUserFacingDetail(
        'Ubuntu is no longer an installed WSL distro, so nothing is registered in it.'
      )
    ).toBe('Ubuntu 已不再是已安裝的 WSL 發行版，因此其中沒有任何註冊項目。')
    expect(
      formatCliUserFacingDetail(
        'WSL (Ubuntu) did not respond in time. It may still be starting; refresh to try again.'
      )
    ).toBe('WSL（Ubuntu）未在時限內回應。它可能仍在啟動中；請重新整理後再試一次。')
    expect(
      formatCliUserFacingDetail(
        "Error invoking remote method 'cli:installWsl': WslCliUnreachableError: WSL (Ubuntu) did not respond in time. It may still be starting; try again."
      )
    ).toBe('WSL（Ubuntu）未在時限內回應。它可能仍在啟動中；請再試一次。')
    expect(formatCliUserFacingDetail('Unknown CLI status detail')).toBe('Unknown CLI status detail')
  })
})
