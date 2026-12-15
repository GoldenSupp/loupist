import { Copy } from 'lucide-react'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { ChartView } from '../../../../shared/chart'
import { watchChartId } from '../../../../shared/watch-listing'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { chartSource } from './chart-labels'
import type { InvestmentModel } from './investment-context'
import { useProjectWatch } from './use-project-watch'
import { lookupChartCatalogMeta, resolveWatchDisplay } from './watch-display'

export function ChartTitle({ model, data }: { model: InvestmentModel; data: ChartView }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const symbol = data.objectRef.id
  const watch = useProjectWatch(model.scope)
  const entries = watch && typeof watch === 'object' ? watch.entries : model.assets
  const entry = entries.find((item) => watchChartId(item) === symbol)
  const watched = entry && resolveWatchDisplay(entry.asset, locale, entry.id)
  const catalog = useMemo(() => lookupChartCatalogMeta(symbol, locale), [locale, symbol])
  const name = watched?.primaryName || catalog?.companyName || symbol
  const listing = [
    watched?.ticker,
    watched ? watched.exchange : catalog?.exchange,
    watched?.currency
  ]
    .filter(Boolean)
    .join(' / ')
  const source = chartSource(t, data)
  const copyLabel = t('investment.chart.copyId', 'Copy chart ID')
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      <strong className="min-w-0 max-w-64 truncate text-sm" title={name}>
        {name}
      </strong>
      {listing && (
        <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground" title={listing}>
          {listing}
        </span>
      )}
      {name !== symbol && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={copyLabel}
              onClick={() => {
                void navigator.clipboard.writeText(symbol).then(
                  () => toast.success(t('investment.chart.idCopied', 'Chart ID copied')),
                  () =>
                    toast.error(t('investment.chart.copyFailed', 'Could not copy the chart ID.'))
                )
              }}
            >
              <Copy />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {copyLabel} · {symbol}
          </TooltipContent>
        </Tooltip>
      )}
      {source && source !== name && (
        <span
          className="hidden max-w-56 truncate text-xs text-muted-foreground @xl:block"
          title={source}
        >
          {source}
        </span>
      )}
    </div>
  )
}
