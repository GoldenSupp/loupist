import { useSyncExternalStore } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { Holding, PortfolioView } from '../../../../shared/portfolio/portfolio'
import { Badge } from '../ui/badge'
import type { InvestmentModel } from './investment-context'
import { canDisplayPortfolio, type PortfolioInput } from './portfolio-input'

export function PortfolioReadout({
  input,
  model,
  target
}: {
  input?: PortfolioInput | null
  model: InvestmentModel
  target: string | null
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const signal = input?.signal
  const revoked = useSyncExternalStore(
    (notify) => {
      signal?.addEventListener('abort', notify)
      return () => signal?.removeEventListener('abort', notify)
    },
    () => !signal || signal.aborted
  )
  const visible = useAppStore((state) => !!input && canDisplayPortfolio(state, model.scope, input))
  if (!visible || revoked || !input?.view?.head) {
    return (
      <>
        <h2 className="font-medium">{t('investment.noPortfolio', 'No portfolio connected')}</h2>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.portfolioHelp',
            'Prepare a chat draft without an account. Holdings, balances and unrealized gains cannot be read or saved here.'
          )}
        </p>
      </>
    )
  }

  const { head, positions, scope } = input.view
  if (
    (target !== null && target !== scope.sessionId) ||
    (model.active?.contentType === 'agent-session' && model.active.entityId !== scope.sessionId)
  ) {
    return <p>{t('investment.hiddenPortfolio', 'Portfolio hidden for this conversation.')}</p>
  }

  const origin =
    scope.origin === 'conversation'
      ? t('investment.conversationSource', 'Conversation')
      : t('investment.toolSource', 'Tool report')
  const label = input.sourceLabel.trim()
  const showLabel =
    label && ![scope.accountId, scope.grantId].some((id) => id && label.includes(id))
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'long' })
  const asOf = (us: number) =>
    t('investment.asOf', 'As of {{time}}', { time: dates.format(Math.floor(us / 1000)) })
  const freshness = {
    current: t('investment.valueCurrent', 'Current'),
    stale: t('investment.valueStale', 'Stale'),
    missing: t('investment.notReported', 'Not reported'),
    'unknown-currency': t('investment.unrecognizedCurrency', 'Unknown currency')
  }
  function amount(
    value: Holding['unrealizedPnl'],
    status: PortfolioView['positions'][number]['valuationStatus']
  ) {
    if (!value || status === 'missing') {
      return <dd>{freshness.missing}</dd>
    }
    return (
      <dd>
        <p className="tabular-nums">
          <bdi>
            {value.amount.value} {value.unit}
          </bdi>
          {value.currency && value.currency !== value.unit && <> · {value.currency}</>}
        </p>
        <p className="text-xs">
          {freshness[status]}
          {' · '}
          <span className="text-muted-foreground">{asOf(value.observedUs)}</span>
        </p>
      </dd>
    )
  }
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">
            <bdi>{showLabel ? label : origin}</bdi>
          </h2>
          <Badge variant="secondary">
            {scope.mode === 'paper'
              ? t('investment.paperMode', 'Paper mode')
              : t('investment.liveMode', 'Live mode')}
          </Badge>
          <Badge variant="outline">{t('investment.readOnly', 'Read-only')}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          {showLabel && <>{origin} · </>}
          {asOf(head.observedUs)}
        </p>
      </header>
      {positions.length === 0 ? (
        <p>{t('investment.noPositions', 'No holdings reported.')}</p>
      ) : (
        <ol className="divide-y border-y">
          {positions.map(
            ({ holding, observation, valuationStatus, unrealizedPnlStatus }, index) => (
              <li key={holding.positionId} className="space-y-2 py-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h3 className="font-medium">
                    <span className="text-xs text-muted-foreground">{index + 1}. </span>
                    <bdi>{holding.name}</bdi>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    <bdi>
                      {holding.market ?? t('investment.unknownMarket', 'Market unspecified')}
                    </bdi>
                    {' · '}
                    {holding.currency ?? t('investment.unknownCurrency', 'Currency unspecified')}
                  </p>
                </div>
                <dl className="flex flex-col gap-2 @xl:flex-row @xl:gap-4">
                  <div className="min-w-0 @xl:flex-1">
                    <dt className="text-xs text-muted-foreground">
                      {holding.isCash === true
                        ? t('investment.cashBalance', 'Cash balance')
                        : t('investment.quantity', 'Quantity')}
                    </dt>
                    <dd>
                      <p className="tabular-nums">
                        <bdi>
                          {holding.quantity.value} {holding.unit}
                        </bdi>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {asOf(observation.observedUs)}
                      </p>
                    </dd>
                  </div>
                  <div className="min-w-0 @xl:flex-1">
                    <dt className="text-xs text-muted-foreground">
                      {t('investment.valuation', 'Reported value')}
                    </dt>
                    {amount(holding.valuation, valuationStatus)}
                  </div>
                  <div className="min-w-0 @xl:flex-1">
                    <dt className="text-xs text-muted-foreground">
                      {t('investment.unrealizedPnl', 'Reported unrealized P&L')}
                    </dt>
                    {amount(holding.unrealizedPnl, unrealizedPnlStatus)}
                  </div>
                </dl>
              </li>
            )
          )}
        </ol>
      )}
      <p className="text-settings-detail text-muted-foreground">
        {t('investment.privateReport', 'This report stays out of chat drafts unless you copy it.')}
      </p>
    </div>
  )
}
