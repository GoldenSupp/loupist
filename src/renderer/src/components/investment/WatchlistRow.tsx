import { LineChart, X } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { WatchEntry } from '../../../../shared/desktop-assets'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { buildCatalogQuoteText, WatchCitationPopover } from './CatalogReference'
import type { InvestmentModel } from './investment-context'
import type { WatchlistViewPrefs } from './investment-view-prefs'
import { SAMPLE_WATCHLIST_ITEMS } from './sample-research-data'
import { resolveWatchDisplay } from './watch-display'

export type WatchListItem = Omit<WatchEntry, 'status'> & { status?: WatchEntry['status'] }

export function WatchlistRow({
  entry,
  model,
  destination,
  keepFocus,
  prefs,
  busy,
  disabled,
  onRemove
}: {
  entry: WatchListItem
  model: InvestmentModel
  destination: InvestmentModel
  keepFocus: boolean
  prefs: WatchlistViewPrefs
  busy: boolean
  disabled: boolean
  onRemove: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const display = resolveWatchDisplay(entry.asset, locale)

  const sampleQuote = model.workspace.sampleEnabled
    ? SAMPLE_WATCHLIST_ITEMS.find(
        (item) =>
          item.symbol.toUpperCase() === display.chartSymbol.toUpperCase() ||
          item.symbol.toUpperCase() === display.primaryName.toUpperCase()
      )
    : undefined

  const metaParts = [
    prefs.showTicker ? display.ticker : '',
    prefs.showExchange ? display.exchange : '',
    prefs.showCurrency ? display.currency : ''
  ].filter(Boolean)

  const quoteText = entry.asset.candidate
    ? buildCatalogQuoteText(entry.asset.candidate, locale, display.primaryName)
    : [display.primaryName, ...metaParts].filter(Boolean).join(' · ')

  const openChart = (): void => {
    model.openObject(
      {
        kind: 'chart',
        objectId: display.chartSymbol,
        label: display.primaryName
      },
      'open-beside',
      { kind: 'user' }
    )
  }

  const openChartLabel = t('investment.openChartForAsset', 'Open chart')
  const removeLabel = t('investment.unwatch', 'Remove')
  const unavailableStatus =
    entry.status === 'changed' || entry.status === 'missing'
      ? entry.status === 'changed'
        ? t('investment.referenceChanged', 'Updated')
        : t('investment.referenceMissing', 'Offline')
      : null

  return (
    <li
      className={cn(
        'group flex items-center justify-between gap-3 px-3 transition-colors hover:bg-accent/50',
        prefs.density === 'compact' ? 'py-1.5' : 'py-2.5'
      )}
    >
      <button
        type="button"
        onClick={openChart}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-foreground">
              {display.primaryName}
            </span>
            {metaParts.length > 0 ? (
              <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                {metaParts.join(' · ')}
              </span>
            ) : null}
            {prefs.showFigi && display.figi ? (
              <span className="hidden shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-3xs text-muted-foreground @md:inline-block">
                {display.figi}
              </span>
            ) : null}
            {unavailableStatus ? (
              <span className="shrink-0 text-2xs text-muted-foreground">{unavailableStatus}</span>
            ) : null}
          </div>
          {prefs.showNotes && display.note ? (
            <p className="truncate text-2xs text-muted-foreground">{display.note}</p>
          ) : null}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-2">
        {sampleQuote ? (
          <div className="flex items-baseline gap-2 font-mono text-xs tabular-nums">
            <span className="text-foreground">{sampleQuote.lastPrice}</span>
            <span className={sampleQuote.positive ? 'text-status-success' : 'text-destructive'}>
              {sampleQuote.deltaPct}
            </span>
          </div>
        ) : null}
        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted-inset"
                aria-label={openChartLabel}
                onClick={openChart}
              >
                <LineChart />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {openChartLabel}
            </TooltipContent>
          </Tooltip>
          <WatchCitationPopover
            model={destination}
            keepFocus={keepFocus}
            quoteText={quoteText}
            disabled={busy}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted-destructive"
                aria-label={removeLabel}
                disabled={busy || disabled}
                onClick={() => onRemove(entry.id)}
              >
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {removeLabel}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </li>
  )
}
