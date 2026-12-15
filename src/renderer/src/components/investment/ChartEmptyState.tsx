import { useRef } from 'react'
import { FileSpreadsheet, LineChart, ListChecks } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import { useProjectWatch } from './use-project-watch'
import { resolveWatchDisplay } from './watch-display'

export function ChartEmptyState({
  model,
  openCsvOnMount = false,
  error,
  onSelectFile
}: {
  model: InvestmentModel
  openCsvOnMount?: boolean
  error: string
  onSelectFile: (file: File) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const watch = useProjectWatch(model.scope)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const entries = watch && typeof watch === 'object' ? watch.entries : model.assets
  const watchedCharts = entries
    .map((entry) => resolveWatchDisplay(entry.asset, locale, entry.id))
    .filter((display): display is typeof display & { chartSymbol: string } =>
      Boolean(display.chartSymbol)
    )
    .slice(0, 6)

  return (
    <div
      data-chart-empty-state="true"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6 text-center"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) {
            onSelectFile(file)
          }
        }}
      />
      <div className="flex max-w-md flex-col items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-xs">
          <LineChart className="size-5" />
        </div>
        <div className="space-y-1">
          <h2 className="text-sm font-medium text-foreground">
            {openCsvOnMount
              ? t('investment.chart.openCsvTitle', 'Open a local price CSV')
              : t('investment.chart.emptyTitle', 'No chart open')}
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t(
              'investment.chart.emptyDescription',
              'Import a local CSV price file or open a tracked symbol from your Watchlist.'
            )}
          </p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="max-w-md text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" size="sm" onClick={() => fileInputRef.current?.click()}>
          <FileSpreadsheet className="size-3.5" />
          {t('investment.chart.openCsv', 'Open CSV')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            model.openObject({
              kind: 'watchlist',
              objectId: 'watch',
              label: t('investment.watch', 'Watchlist')
            })
          }
        >
          <ListChecks className="size-3.5" />
          {t('investment.watch', 'Watchlist')}
        </Button>
      </div>

      {watchedCharts.length > 0 ? (
        <div className="flex max-w-md flex-wrap items-center justify-center gap-1.5">
          {watchedCharts.map((display) => (
            <Button
              key={display.chartSymbol}
              type="button"
              size="xs"
              className="max-w-full"
              variant="secondary"
              onClick={() =>
                model.openObject({
                  kind: 'chart',
                  objectId: display.chartSymbol,
                  label: display.primaryName
                })
              }
            >
              <span className="truncate">
                {[display.primaryName, display.ticker, display.exchange, display.currency]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
