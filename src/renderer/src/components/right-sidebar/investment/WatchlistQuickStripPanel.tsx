import { Columns2, LineChart } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useInvestment, useInvestmentContext } from '@/components/investment/investment-context'
import { useProjectWatch } from '@/components/investment/use-project-watch'
import { resolveWatchDisplay } from '@/components/investment/watch-display'
import { formatWatchQuote, watchDeltaToneClass } from '@/components/investment/watch-quote-format'

export function WatchlistQuickStripPanel(): React.JSX.Element {
  const t = useTranslate()
  const scope = useInvestmentContext()

  if (!scope) {
    return (
      <div className="p-3 text-xs text-muted-foreground">
        {t('investment.unavailable', 'This view is unavailable in the current workspace.')}
      </div>
    )
  }

  return <WatchlistStripBody scope={scope} />
}

function WatchlistStripBody({
  scope
}: {
  scope: NonNullable<ReturnType<typeof useInvestmentContext>>
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const model = useInvestment(scope)
  const watch = useProjectWatch(scope)
  const watchQuotesById =
    watch && typeof watch === 'object'
      ? new Map(watch.entries.map((entry) => [entry.id, entry.quote]))
      : undefined
  const entries = watch && typeof watch === 'object' ? watch.entries : model.assets
  const items = entries.map((entry) => {
    const display = resolveWatchDisplay(entry.asset, locale)
    return {
      id: entry.id,
      title: display.primaryName,
      chartSymbol: display.chartSymbol,
      secondary: [display.ticker, display.exchange].filter(Boolean).join(' · '),
      quote: formatWatchQuote(watchQuotesById?.get(entry.id), locale)
    }
  })

  return (
    <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-xs">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t('investment.watch', 'Watchlist')}
        </p>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() =>
            model.openObject(
              { kind: 'watchlist', objectId: 'watch', label: t('investment.watch', 'Watchlist') },
              'focus',
              { kind: 'user' }
            )
          }
        >
          {t('investment.watchOpenFull', 'Manage')}
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground">
          {t('investment.emptyWatchShort', 'No watched assets yet.')}
        </p>
      ) : (
        <ul className="space-y-1">
          {items.map((item) => {
            const sideLabel = t('investment.openBeside', 'Open {{view}} to the side', {
              view: item.title
            })
            return (
              <li key={item.id} className="group flex items-center gap-1 rounded-md">
                <Button
                  type="button"
                  size="toolbar"
                  variant="ghost-inset"
                  className="min-w-0 flex-1 justify-start"
                  onClick={() =>
                    model.openObject(
                      { kind: 'chart', objectId: item.chartSymbol, label: item.title },
                      'focus',
                      { kind: 'user' }
                    )
                  }
                >
                  <LineChart className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {item.title}
                  </span>
                  {item.secondary ? (
                    <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                      {item.secondary}
                    </span>
                  ) : null}
                  {item.quote ? (
                    <span
                      data-watch-strip-quote="true"
                      className="ml-auto flex shrink-0 items-baseline gap-1 font-mono text-2xs tabular-nums"
                    >
                      <span className="text-foreground">{item.quote.priceText}</span>
                      {item.quote.deltaText ? (
                        <span className={watchDeltaToneClass(item.quote.direction)}>
                          {item.quote.deltaText}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </Button>
                <span className="inline-flex opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost-muted-inset"
                        aria-label={sideLabel}
                        onClick={() =>
                          model.openObject(
                            { kind: 'chart', objectId: item.chartSymbol, label: item.title },
                            'open-beside',
                            { kind: 'user' }
                          )
                        }
                      >
                        <Columns2 className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={4}>
                      {sideLabel}
                    </TooltipContent>
                  </Tooltip>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
