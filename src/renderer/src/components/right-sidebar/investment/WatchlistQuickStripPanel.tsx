import { Columns2, LineChart } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useInvestment, useInvestmentContext } from '@/components/investment/investment-context'
import { SAMPLE_WATCHLIST_ITEMS } from '@/components/investment/sample-research-data'
import { useProjectWatch } from '@/components/investment/use-project-watch'
import { resolveWatchDisplay } from '@/components/investment/watch-display'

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
  const entries = watch && typeof watch === 'object' ? watch.entries : model.assets
  const items = entries.length
    ? entries.map((entry) => {
        const display = resolveWatchDisplay(entry.asset, locale)
        return {
          id: entry.id,
          title: display.primaryName,
          chartSymbol: display.chartSymbol,
          secondary: [display.ticker, display.exchange].filter(Boolean).join(' · '),
          lastPrice: '',
          deltaPct: '',
          positive: true
        }
      })
    : model.workspace.sampleEnabled
      ? SAMPLE_WATCHLIST_ITEMS.map((item) => ({
          id: item.symbol,
          title: item.symbol,
          chartSymbol: item.symbol,
          secondary: item.market,
          lastPrice: item.lastPrice,
          deltaPct: item.deltaPct,
          positive: item.positive
        }))
      : []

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
                  <span className="truncate font-medium text-foreground">{item.title}</span>
                  {item.secondary ? (
                    <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                      {item.secondary}
                    </span>
                  ) : null}
                  {item.lastPrice || item.deltaPct ? (
                    <span className="ms-auto flex items-center gap-2 font-mono tabular-nums">
                      {item.lastPrice ? (
                        <span className="text-foreground">{item.lastPrice}</span>
                      ) : null}
                      {item.deltaPct ? (
                        <span
                          className={cn(
                            'text-2xs',
                            item.positive ? 'text-status-success' : 'text-destructive'
                          )}
                        >
                          {item.deltaPct}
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
