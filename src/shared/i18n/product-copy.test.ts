import { expect, it } from 'vitest'
import { createOrcaI18n } from './orca-i18n-instance'

it('brands English fallbacks and lazy catalogs before substituting untrusted names', async () => {
  const { translate, i18n } = createOrcaI18n({
    englishResources: {},
    loadCatalog: async () => ({ menu: { restart: 'Orca에서 {{project}} 열기' } })
  })
  expect(
    translate(
      'missing',
      'Loupist AIE · ORCA · orca-dev · ORCA_CLI_COMMAND · ~/.orca · orca.yaml · {{project}}',
      { project: 'Orca' }
    )
  ).toBe('Loupist · Loupist · loupist-dev · ORCA_CLI_COMMAND · ~/.orca · orca.yaml · Orca')
  await i18n.changeLanguage('ko')
  expect(translate('menu.restart', 'Open', { project: 'Orca' })).toBe('Loupist에서 Orca 열기')
})
