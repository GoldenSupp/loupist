import type { Translate } from '@/i18n/use-translate'
import type { InvestmentView } from './investment-state'

export function viewLabels(t: Translate): Record<InvestmentView, string> {
  return {
    setup: t('investment.wiki.rules', 'My Rules'),
    watch: t('investment.watch', 'Watchlist'),
    portfolio: t('investment.portfolio', 'Portfolio'),
    world: 'World',
    lens: 'Lens'
  }
}
