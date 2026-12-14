import { WorkspaceBooks } from './WorkspaceBooks'
import { useWorkspaceData } from './WorkspaceData'
import { useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import type { InvestmentModel } from './investment-context'
import {
  DEFAULT_PORTFOLIO_PREFS,
  PORTFOLIO_PREFS_KEY,
  useInvestmentViewPrefs
} from './investment-view-prefs'
import { PaperPortfolio, type PaperPane } from './PaperPortfolio'
import { PortfolioHeaderControls, type PortfolioRoute } from './PortfolioHeaderControls'
import { formatPortfolioQuantity } from './PortfolioLedgerTable'
import { PortfolioReadout } from './PortfolioReadout'
import { SavedPortfolio } from './SavedPortfolio'
import { ChatDraft, SessionChoices } from './SessionChoices'
import { SamplePortfolioPreview } from './SampleWorkspacePreviews'
import type { PortfolioSourceKind } from './portfolio-ghost-diff'
import { canDisplayPortfolio } from './portfolio-input'
import { usePanePortfolio } from './portfolio-source'
import { createSamplePortfolioPositions } from './sample-research-data'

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
        <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground">
          {positionCount}
        </p>
      </div>
      <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
        <p className="text-2xs text-muted-foreground">
          {t('investment.portfolioView.kpi.cash', 'Cash')}
        </p>
        <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground">
          {cashTotal ? `${cashTotal} ${cashCurrency ?? ''}`.trim() : '—'}
        </p>
      </div>
      <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
        <p className="text-2xs text-muted-foreground">
          {t('investment.portfolioView.kpi.holdings', 'Tracked units')}
        </p>
        <p className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-foreground">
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

export function PortfolioSurface({
  model,
  paper,
  paneTabId
}: {
  model: InvestmentModel
  paper?: PaperPane
  paneTabId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [prefs, setPrefs] = useInvestmentViewPrefs(PORTFOLIO_PREFS_KEY, DEFAULT_PORTFOLIO_PREFS)
  const [route, setRoute] = useState<PortfolioRoute>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [samplePositions, setSamplePositions] = useState(createSamplePortfolioPositions)
  const [sampleSourceKind, setSampleSourceKind] = useState<PortfolioSourceKind>('chat')
  const [sampleGhostPending, setSampleGhostPending] = useState(true)

  const paneInput = usePanePortfolio(paneTabId)
  const liveReportVisible = useAppStore((state) =>
    paneInput && !('getSnapshot' in paneInput)
      ? canDisplayPortfolio(state, model.scope, paneInput)
      : false
  )
  const hasLiveReport =
    liveReportVisible && paneInput && !('getSnapshot' in paneInput) && !!paneInput.view?.head
  const isLocal = model.scope.host === 'local'
  const showBooks = isLocal && prefs.mode === 'live' && !!window.api?.loupist
  const data = useWorkspaceData(showBooks ? model.scope.workspace : '', 'portfolio')
  const hasBooks = showBooks && !!(data.books?.books.length || data.books?.pending.length)
  const showSample =
    model.workspace.sampleEnabled &&
    !hasBooks &&
    !hasLiveReport &&
    (prefs.mode !== 'paper' || !paper)
  const activePositions = hasLiveReport
    ? (paneInput.view?.positions ?? [])
    : showSample
      ? samplePositions
      : []

  const nonCashPositions = activePositions.filter((p) => !p.holding.isCash)
  const cashPositions = activePositions.filter((p) => p.holding.isCash)
  const primaryCash = cashPositions[0]?.holding
  const cashSum = cashPositions.reduce((acc, row) => {
    const val = Number(row.holding.quantity.value)
    return Number.isFinite(val) ? acc + val : acc
  }, 0)
  const formattedCash =
    cashPositions.length > 0 &&
    cashPositions.every((p) => p.holding.currency === primaryCash?.currency) &&
    Number.isFinite(cashSum)
      ? formatPortfolioQuantity(String(cashSum), locale)
      : null

  const holdingsUnits = new Map<string, number>()
  for (const row of nonCashPositions) {
    const numeric = Number(row.holding.quantity.value)
    if (Number.isFinite(numeric)) {
      holdingsUnits.set(row.holding.unit, (holdingsUnits.get(row.holding.unit) ?? 0) + numeric)
    }
  }
  const holdingsSummary =
    [...holdingsUnits.entries()]
      .map(([unit, sum]) => `${formatPortfolioQuantity(String(sum), locale)} ${unit}`)
      .join(' · ') || null

  const pendingCount = showSample && sampleGhostPending ? 1 : 0
  const session = model.sessions.find((item) => item.id === target)
  const statement = model.workspace.statements.get(session?.id ?? '') ?? ''

  const cancel = (): void => {
    setRoute(null)
    setTarget(null)
    if (prefs.mode === 'paper' && route === 'paper') {
      setPrefs({ mode: 'live' })
    }
  }

  const switchMode = (nextMode: 'live' | 'paper'): void => {
    setPrefs({ mode: nextMode })
    if (nextMode === 'paper') {
      setTarget(null)
      if (paper && isLocal) {
        setRoute('paper')
      } else {
        setSampleSourceKind('paper')
        setRoute(null)
      }
      return
    }
    if (route === 'paper') {
      setRoute(null)
    }
    setSampleSourceKind('chat')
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
          route &&
          route !== 'paper'
        ) {
          event.stopPropagation()
          event.preventDefault()
          cancel()
        }
      }}
    >
      <PortfolioHeaderControls
        prefs={prefs}
        setPrefs={setPrefs}
        route={route}
        canLocalEdit={!!paper && isLocal}
        sampleEnabled={!!model.workspace.sampleEnabled && !hasBooks}
        hasLiveReport={!!hasLiveReport}
        sampleSourceKind={sampleSourceKind}
        onSelectSampleSource={(kind) => {
          setSampleSourceKind(kind)
          setSampleGhostPending(true)
        }}
        onResetSample={() => {
          setSamplePositions(createSamplePortfolioPositions())
          setSampleGhostPending(true)
        }}
        onSelectRoute={(next) => {
          setTarget(null)
          setRoute(next)
        }}
        onSwitchMode={switchMode}
        onCancelRoute={cancel}
      />

      {showBooks && <WorkspaceBooks data={data} />}
      {route === 'saved' ? (
        paper && isLocal ? (
          <SavedPortfolio
            model={model}
            pane={paper}
            cancel={cancel}
            showSource={prefs.showSource}
            showCurrency={prefs.showCurrency}
            showDetails={prefs.showDetails}
          />
        ) : null
      ) : route === 'paper' && paper && isLocal ? (
        <PaperPortfolio pane={paper} model={model} cancel={cancel} />
      ) : (
        <>
          {activePositions.length > 0 ? (
            <PortfolioKpiStrip
              positionCount={activePositions.length}
              cashTotal={formattedCash}
              cashCurrency={primaryCash?.currency ?? null}
              holdingsSummary={holdingsSummary}
              pendingCount={pendingCount}
            />
          ) : null}

          {showSample ? (
            <SamplePortfolioPreview
              workspaceTitle={model.scope.title}
              positions={samplePositions}
              onPositionsChange={setSamplePositions}
              sourceKind={sampleSourceKind}
              ghostPending={sampleGhostPending}
              onGhostPendingChange={setSampleGhostPending}
              showSource={prefs.showSource}
              showCurrency={prefs.showCurrency}
              showDetails={prefs.showDetails}
            />
          ) : null}

          <PortfolioReadout
            model={model}
            paneTabId={paneTabId}
            target={target}
            showSource={prefs.showSource}
            showCurrency={prefs.showCurrency}
            showDetails={prefs.showDetails}
            hideEmpty={!hasLiveReport || !!route}
          />

          {!hasLiveReport && !hasBooks && !model.workspace.sampleEnabled && !route ? (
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
                {paper && isLocal ? (
                  <Button type="button" size="sm" onClick={() => setRoute('saved')}>
                    {t('investment.addHoldingsAction', 'Add holdings')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => model.actions.update({ sampleEnabled: true })}
                >
                  {t('investment.loadSample', 'Load sample')}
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
                  {t(
                    'investment.statement',
                    'Describe holdings, changes, or quantities to summarize.'
                  )}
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
                            'Summarize my statement for review. Separate current holdings, changes and assumptions. Leave unknowns blank. Do not save, trade or connect to any account.'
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
        </>
      )}
    </section>
  )
}
