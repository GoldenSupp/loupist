import { Copy, FileSpreadsheet } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { feedStatus, type ChartState, type ChartView } from '../../../../shared/chart'
import { watchChartId } from '../../../../shared/watch-listing'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { isChartReplay } from '../../../../shared/chart-sample'
import { ChartReplay } from './ChartReplay'
import { chartStatusLabel } from './ChartStatusFooter'
import type { RunChart } from './chart-studies'
import { chartSource } from './chart-labels'
import type { InvestmentModel } from './investment-context'
import { useProjectWatch } from './use-project-watch'
import { lookupChartCatalogMeta, resolveWatchDisplay } from './watch-display'

function ChartTitle({ model, data }: { model: InvestmentModel; data: ChartView }) {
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

export function ChartHeader({
  model,
  data,
  state,
  now,
  pinned,
  run,
  load,
  openCsvOnMount
}: {
  model: InvestmentModel
  data: ChartView
  state: ChartState
  now: number
  pinned: boolean
  run: RunChart
  load: (file: File) => Promise<void>
  openCsvOnMount: boolean
}) {
  const t = useTranslate()
  const input = useRef<HTMLInputElement>(null)
  const rawStatus = pinned
    ? 'Snapshot'
    : isChartReplay(data)
      ? 'Simulation'
      : state.sample
        ? 'Sample'
        : feedStatus(state.feed, now)
  const statusLabel = chartStatusLabel(t, rawStatus)
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <ChartTitle model={model} data={data} />
      <span
        className={`rounded-full border px-2 py-0.5 text-2xs ${
          rawStatus === 'Live'
            ? 'text-status-success'
            : rawStatus === 'Stale' || rawStatus === 'Reconnecting'
              ? 'text-status-warning-text'
              : 'text-muted-foreground'
        }`}
      >
        {pinned && isChartReplay(data)
          ? `${chartStatusLabel(t, 'Simulation')} · ${statusLabel}`
          : statusLabel}
      </span>
      <div className="ml-auto flex max-w-full flex-wrap items-center gap-1">
        {!pinned && (
          <>
            <ChartReplay model={model} state={state} run={run} />
            <input
              type="file"
              accept=".csv,.json"
              className="hidden"
              ref={input}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) {
                  void load(f)
                }
              }}
            />
            <Button
              size="toolbar"
              variant={openCsvOnMount ? 'default' : 'ghost'}
              onClick={() => input.current?.click()}
            >
              <FileSpreadsheet />
              {t('investment.chart.openCsv', 'Open CSV')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
