import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { Holding, PortfolioView } from '../../../../shared/portfolio/portfolio'
import { Badge } from '../ui/badge'
import type { InvestmentModel } from './investment-context'
import { ConversationHolding, useConversationHolding } from './ConversationHolding'
import type { ConversationPortfolio } from '../../../../shared/portfolio/conversation'
import { usePanePortfolio } from './portfolio-source'
import { canDisplayPortfolio, type PortfolioInput, type PortfolioReport } from './portfolio-input'

export function PortfolioReadout({
  input: provided,
  paneTabId,
  model,
  target
}: {
  input?: PortfolioInput | null
  paneTabId?: string
  model: InvestmentModel
  target: string | null
}) {
  const scoped = usePanePortfolio(paneTabId)
  const input = provided ?? scoped
  return input && 'getSnapshot' in input ? (
    <ConversationReadout key={input.current.grantId} source={input} model={model} target={target} />
  ) : (
    <Report input={input} model={model} target={target} />
  )
}

function ConversationReadout({
  source,
  model,
  target
}: {
  source: ConversationPortfolio
  model: InvestmentModel
  target: string | null
}) {
  const t = useTranslate()
  const status = useRef<HTMLParagraphElement>(null)
  const result = useConversationHolding(model, source, target)
  const session = model.sessions.find((item) => item.id === source.current.sessionId)
  const reviewingManual = source.current.sourceId === 'local-entry' && !!result?.proposal
  useLayoutEffect(() => {
    if (reviewingManual) {
      status.current?.focus()
    }
  }, [reviewingManual])
  if (!result || !session) {
    return <Report model={model} target={target} />
  }
  const { view, proposal, outcome, decide } = result
  const input: PortfolioReport = {
    current: source.current,
    agent: source.agent,
    signal: source.signal,
    sourceLabel:
      source.current.sourceId === 'local-entry' ? t('investment.manualSource', 'Manual entry') : '',
    view
  }
  return (
    <>
      {view.head && <Report model={model} target={target} input={input} />}
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        className="text-settings-detail text-muted-foreground"
      >
        {outcome === 'confirmed'
          ? t('investment.holdingConfirmed', 'Holding updated in this window.')
          : outcome === 'discarded'
            ? t('investment.holdingDiscarded', 'Holding discarded.')
            : outcome === 'rejected'
              ? t(
                  'investment.holdingRejected',
                  'Could not apply this holding. Request a new review.'
                )
              : !view.head && !proposal
                ? t('investment.holdingWaiting', 'No current holding to review.')
                : null}
      </p>
      {proposal && (
        <ConversationHolding
          key={proposal.sequence}
          proposal={proposal}
          status={status}
          decide={(action) => {
            decide(action)
            status.current?.focus()
          }}
          label={session.label}
          replacing={view.positions.findIndex(
            ({ holding }) => holding.positionId === proposal.statement.holdings[0].positionId
          )}
        />
      )}
    </>
  )
}

function Report({
  input,
  model,
  target
}: {
  input?: PortfolioReport | null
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
            'You can prepare a chat draft without an account. Brokerage balances, prices and gains are unavailable.'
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

  const saved = scope.origin === 'conversation' && scope.sourceId === 'saved-manual'
  const origin = saved
    ? t('investment.savedOrigin', 'Entered by you')
    : scope.origin === 'conversation'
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
            {saved
              ? t('investment.localSaved', 'Saved locally')
              : scope.mode === 'paper'
                ? t('investment.paperMode', 'Paper mode')
                : t('investment.liveMode', 'Live mode')}
          </Badge>
          {!saved && scope.sourceId !== 'local-entry' && (
            <Badge variant="outline">{t('investment.readOnly', 'Read-only')}</Badge>
          )}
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
                        : holding.isCash === false
                          ? t('investment.nonCashQuantity', 'Non-cash quantity')
                          : t('investment.quantity', 'Quantity')}
                    </dt>
                    <dd>
                      <p className="tabular-nums">
                        <bdi dir="ltr">{holding.quantity.value}</bdi> <bdi>{holding.unit}</bdi>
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
