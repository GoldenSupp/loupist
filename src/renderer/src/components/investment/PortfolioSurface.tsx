import { useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import type { InvestmentModel } from './investment-context'
import { PortfolioHeaderControls, type PortfolioRoute } from './PortfolioHeaderControls'
import { ChatDraft, SessionChoices } from './SessionChoices'
import { WorkspaceBooks } from './WorkspaceBooks'
import { useWorkspaceData } from './WorkspaceData'

import { exactTotal } from './portfolio-review'

function PortfolioKpiStrip({
  positionCount,
  cashTotal,
  cashCurrency,
  holdingsSummary,
  pendingCount
}: {
  positionCount: number
  cashTotal: string | null
  cashCurrency: string | null
  holdingsSummary: string | null
  pendingCount: number
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="grid grid-cols-1 gap-2.5 @md:grid-cols-3">
      <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
        <p className="text-2xs text-muted-foreground">
          {t('investment.portfolioView.kpi.positions', 'Positions')}
        </p>
        <p className="mt-0.5 break-all font-mono text-base font-semibold tabular-nums text-foreground">
          {positionCount}
        </p>
      </div>
      <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
        <p className="text-2xs text-muted-foreground">
          {t('investment.portfolioView.kpi.cash', 'Cash')}
        </p>
        <p className="mt-0.5 break-all font-mono text-base font-semibold tabular-nums text-foreground">
          {cashTotal ? `${cashTotal} ${cashCurrency ?? ''}`.trim() : '—'}
        </p>
      </div>
      <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
        <p className="text-2xs text-muted-foreground">
          {t('investment.portfolioView.kpi.holdings', 'Tracked units')}
        </p>
        <p className="mt-0.5 break-all font-mono text-base font-semibold tabular-nums text-foreground">
          {holdingsSummary ?? '—'}
        </p>
        {pendingCount > 0 ? (
          <p className="mt-0.5 text-2xs text-status-warning-text">
            {t('investment.portfolioView.kpi.pendingChanges', '{{count}} pending review', {
              count: pendingCount
            })}
          </p>
        ) : null}
      </div>
    </div>
  )
}

export function PortfolioSurface({ model }: { model: InvestmentModel }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [route, setRoute] = useState<PortfolioRoute>(null)
  const [target, setTarget] = useState<string | null>(null)

  const isLocal = model.scope.host === 'local'
  const showBooks = isLocal && !!window.api?.loupist
  const data = useWorkspaceData(showBooks ? model.scope.workspace : '', 'portfolio')
  const hasBooks =
    showBooks &&
    !!(data.books?.books.length || data.books?.pending.length || data.books?.superseded?.length)
  const activePositions = data.books?.books.flatMap((book) => book.positions) ?? []

  const nonCashPositions = activePositions.filter((p) => !p.isCash)
  const cashPositions = activePositions.filter((p) => p.isCash)
  const primaryCash = cashPositions[0]
  const formattedCash =
    cashPositions.length &&
    cashPositions.every(
      (row) => row.currency === primaryCash.currency && row.unit === primaryCash.unit
    )
      ? exactTotal(
          cashPositions.map((row) => row.quantity.value),
          locale
        )
      : null
  const holdingsUnits = new Map<string, string[]>()
  for (const row of nonCashPositions) {
    const values = holdingsUnits.get(row.unit) ?? []
    values.push(row.quantity.value)
    holdingsUnits.set(row.unit, values)
  }
  const holdingsSummary =
    [...holdingsUnits]
      .map(([unit, values]) => `${exactTotal(values, locale)} ${unit}`)
      .join(' · ') || null

  const pendingCount = data.books?.pending.length ?? 0
  const session = model.sessions.find((item) => item.id === target)
  const statement = model.workspace.statements.get(session?.id ?? '') ?? ''

  const cancel = (): void => {
    setRoute(null)
    setTarget(null)
  }

  return (
    <section
      className="min-w-0 space-y-4"
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          event.nativeEvent.keyCode !== 229 &&
          !event.repeat &&
          route
        ) {
          event.stopPropagation()
          event.preventDefault()
          cancel()
        }
      }}
    >
      <PortfolioHeaderControls
        route={route}
        onSelectRoute={(next) => {
          setTarget(null)
          setRoute(next)
        }}
        onCancelRoute={cancel}
      />

      {activePositions.length > 0 ? (
        <>
          <p className="text-xs text-muted-foreground">
            {t('investment.data.projectTotals', 'Totals across all portfolios in this profile')}
          </p>
          <PortfolioKpiStrip
            positionCount={activePositions.length}
            cashTotal={formattedCash}
            cashCurrency={primaryCash?.currency ?? null}
            holdingsSummary={holdingsSummary}
            pendingCount={pendingCount}
          />
        </>
      ) : null}

      {showBooks && <WorkspaceBooks data={data} />}

      {!hasBooks && !route ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-foreground">
              {t('investment.noHoldingsTitle', 'No portfolio holdings yet')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(
                'investment.portfolioEmptyHint',
                'Add holdings manually, test paper trades, or connect a read-only feed.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => setRoute('record')}>
              {t('investment.record', 'Describe holdings in chat')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setRoute('connect')}>
              {t('investment.connect', 'Connect MCP / CSV / Script')}
            </Button>
          </div>
        </div>
      ) : null}

      {(route === 'record' || route === 'connect') && !session ? (
        <SessionChoices sessions={model.sessions} choose={setTarget} cancel={cancel} />
      ) : null}

      {(route === 'record' || route === 'connect') && session ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">{session.label}</p>
            <Button variant="ghost" size="xs" onClick={() => setTarget(null)}>
              {t('investment.changeSession', 'Change chat')}
            </Button>
          </div>
          {route === 'record' ? (
            <label className="grid gap-1.5 text-xs text-muted-foreground">
              {t('investment.statement', 'Describe holdings, changes, or quantities to summarize.')}
              <Textarea
                value={statement}
                onChange={(event) => model.actions.statement(session.id, event.target.value)}
              />
            </label>
          ) : null}
          {route === 'connect' || statement.trim() ? (
            <ChatDraft
              model={model}
              session={session}
              text={
                route === 'record'
                  ? [
                      t(
                        'investment.recordPrompt',
                        'Record the holdings or changes I specify in my Loupist portfolio. Ask if the portfolio or changes are unclear. Leave unknowns blank. Do not trade or connect to any account.'
                      ),
                      statement
                    ].join('\n\n')
                  : t(
                      'investment.connectPrompt',
                      'Help me plan a read-only portfolio connection. Explain the required fields and permissions without requesting secrets, connecting or placing orders.'
                    )
              }
            />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
