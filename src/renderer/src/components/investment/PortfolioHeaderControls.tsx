import { useState } from 'react'
import { BellRing, Plus, RotateCcw, Settings2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { PortfolioViewPrefs } from './investment-view-prefs'
import { localizedPortfolioSourceLabel, type PortfolioSourceKind } from './portfolio-ghost-diff'
import { SAMPLE_PORTFOLIO_SOURCE_KINDS } from './SampleWorkspacePreviews'

export type PortfolioRoute = 'record' | 'connect' | 'paper' | 'saved' | null

export function PortfolioHeaderControls({
  prefs,
  setPrefs,
  route,
  canLocalEdit,
  sampleEnabled,
  hasLiveReport,
  sampleSourceKind,
  onSelectSampleSource,
  onResetSample,
  onSelectRoute,
  onSwitchMode,
  onCancelRoute
}: {
  prefs: PortfolioViewPrefs
  setPrefs: (patch: Partial<PortfolioViewPrefs>) => void
  route: PortfolioRoute
  canLocalEdit: boolean
  sampleEnabled: boolean
  hasLiveReport: boolean
  sampleSourceKind: PortfolioSourceKind
  onSelectSampleSource: (kind: PortfolioSourceKind) => void
  onResetSample: () => void
  onSelectRoute: (next: PortfolioRoute) => void
  onSwitchMode: (mode: 'live' | 'paper') => void
  onCancelRoute: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const [addOpen, setAddOpen] = useState(false)
  const [alertEnabled, setAlertEnabled] = useState(false)

  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-base font-semibold tracking-tight text-foreground">
          {t('investment.portfolioHeading', 'Portfolio')}
        </h1>
        <div
          role="group"
          aria-label={t('investment.portfolioView.modeLabel', 'Portfolio mode')}
          className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
        >
          <button
            type="button"
            aria-pressed={prefs.mode === 'live' && route !== 'paper'}
            onClick={() => onSwitchMode('live')}
            className={
              prefs.mode === 'live' && route !== 'paper'
                ? 'rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                : 'rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
            }
          >
            {t('investment.liveMode', 'Live')}
          </button>
          <button
            type="button"
            aria-pressed={prefs.mode === 'paper' || route === 'paper'}
            onClick={() => onSwitchMode('paper')}
            className={
              prefs.mode === 'paper' || route === 'paper'
                ? 'rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                : 'rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
            }
          >
            {t('investment.paperMode', 'Paper')}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {route ? (
          <Button type="button" size="sm" variant="ghost" onClick={onCancelRoute}>
            {t('investment.close', 'Close')}
          </Button>
        ) : (
          <Popover open={addOpen} onOpenChange={setAddOpen}>
            <PopoverTrigger asChild>
              <Button type="button" size="sm" variant="default">
                <Plus className="size-3.5" />
                {t('investment.addAction', 'Add')}
              </Button>
            </PopoverTrigger>
            <PopoverContent tone="panel" align="end" className="w-60">
              <div className="space-y-1 p-1.5 text-xs">
                {canLocalEdit ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAddOpen(false)
                        onSelectRoute('saved')
                      }}
                      className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                    >
                      {t('investment.savedOpen', 'Edit saved holdings')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddOpen(false)
                        setPrefs({ mode: 'paper' })
                        onSelectRoute('paper')
                      }}
                      className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                    >
                      {t('investment.localPaper', 'Enter paper holding')}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setAddOpen(false)
                    onSelectRoute('record')
                  }}
                  className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                >
                  {t('investment.record', 'Describe holdings in chat')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddOpen(false)
                    onSelectRoute('connect')
                  }}
                  className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                >
                  {t('investment.connect', 'Connect MCP / CSV / Script')}
                </button>
              </div>
            </PopoverContent>
          </Popover>
        )}

        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={t('investment.alertRule.title', 'Close alert')}
            >
              <BellRing className="size-3.5" />
              {alertEnabled ? (
                <span className="text-2xs text-foreground">
                  {t('investment.alertRule.enabled', 'On')}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent tone="panel" align="end" className="w-64">
            <div className="space-y-3 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  {t('investment.alertRule.title', 'Close alert')}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant={alertEnabled ? 'secondary' : 'outline'}
                  onClick={() => setAlertEnabled((prev) => !prev)}
                >
                  {alertEnabled
                    ? t('holdingRule.pause', 'Pause')
                    : t('investment.alertRule.enable', 'Enable')}
                </Button>
              </div>
              <p className="text-2xs text-muted-foreground">
                {t(
                  'investment.alertRule.shortHint',
                  'Notify when market close triggers a tracked condition.'
                )}
              </p>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => openAutomationsPage()}
              >
                {t('investment.alertRule.manage', 'Open Automations')}
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={t('investment.viewOptions', 'View options')}
            >
              <Settings2 className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent tone="panel" align="end" className="w-72">
            <div className="space-y-3 p-3 text-xs">
              <div className="space-y-1.5">
                <p className="text-2xs font-medium text-muted-foreground">
                  {t('investment.watchlist.columnsLabel', 'Columns')}
                </p>
                <label className="flex cursor-pointer items-center gap-2 py-0.5">
                  <Checkbox
                    checked={prefs.showSource}
                    onCheckedChange={(checked) => setPrefs({ showSource: checked === true })}
                  />
                  <span>{t('investment.ledger.source', 'Source')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 py-0.5">
                  <Checkbox
                    checked={prefs.showCurrency}
                    onCheckedChange={(checked) => setPrefs({ showCurrency: checked === true })}
                  />
                  <span>{t('investment.ledger.currency', 'Currency')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 py-0.5">
                  <Checkbox
                    checked={prefs.showDetails}
                    onCheckedChange={(checked) => setPrefs({ showDetails: checked === true })}
                  />
                  <span>{t('investment.portfolioView.showDetails', 'Show technical details')}</span>
                </label>
              </div>

              {sampleEnabled && !hasLiveReport ? (
                <div className="space-y-2 border-t border-border pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-2xs font-medium text-muted-foreground">
                      {t('investment.portfolioView.sampleSource', 'Preview proposal source')}
                    </p>
                    <button
                      type="button"
                      onClick={onResetSample}
                      className="inline-flex items-center gap-1 text-2xs text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="size-3" />
                      {t('investment.sample.resetDiff', 'Reset')}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {SAMPLE_PORTFOLIO_SOURCE_KINDS.map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => onSelectSampleSource(kind)}
                        className={
                          sampleSourceKind === kind
                            ? 'rounded-sm border border-ring bg-accent px-2 py-0.5 text-2xs font-medium text-foreground'
                            : 'rounded-sm border border-border px-2 py-0.5 text-2xs text-muted-foreground hover:text-foreground'
                        }
                      >
                        {localizedPortfolioSourceLabel(t, kind)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5 border-t border-border pt-2.5">
                <p className="text-2xs text-muted-foreground">
                  {t(
                    'investment.portfolioView.connectGuide',
                    'Connect brokerage feeds via MCP or generate a read-only CSV import script in chat.'
                  )}
                </p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => onSelectRoute('connect')}
                >
                  {t('investment.askToConnect', 'Ask AI to connect')}
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </header>
  )
}
