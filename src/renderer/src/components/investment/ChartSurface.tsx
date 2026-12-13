import { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, GitCompare, Info, Table2 } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import { parseLocalPriceSeries, type ParsedPriceSeriesResult } from './local-price-series-parser'
import { SAMPLE_LUMA_BARS, SAMPLE_SERIES_META, type SamplePriceBar } from './sample-research-data'

export { parseLocalPriceSeries, type ParsedPriceSeriesResult }

export function ChartSurface({
  model,
  symbol,
  revision,
  openCsvOnMount = false
}: {
  model: InvestmentModel
  symbol: string
  revision?: string
  openCsvOnMount?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [showRows, setShowRows] = useState(false)
  const [customSeries, setCustomSeries] = useState<{
    symbol: string
    fileName: string
    bars: SamplePriceBar[]
  } | null>(null)
  const [parseError, setParseError] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState<string>(SAMPLE_SERIES_META.eventDate)

  const bars = customSeries?.bars ?? SAMPLE_LUMA_BARS
  const displaySymbol = customSeries?.symbol ?? (symbol || SAMPLE_SERIES_META.symbol)
  const firstClose = bars[0]?.close ?? 0
  const lastClose = bars.at(-1)?.close ?? 0
  const returnPct = firstClose > 0 ? ((lastClose - firstClose) / firstClose) * 100 : 0
  const positive = returnPct >= 0
  const activeBar = bars.find((b) => b.date === selectedDate) ?? bars.at(-1)

  const points = useMemo(() => {
    const closes = bars.map((b) => b.close)
    const min = Math.min(...closes)
    const max = Math.max(...closes)
    const span = max - min || 1
    return bars.map((bar, index) => {
      const x = bars.length === 1 ? 300 : 20 + (index / (bars.length - 1)) * 560
      const y = 160 - ((bar.close - min) / span) * 124
      return { x, y, bar }
    })
  }, [bars])

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const eventPoint = points.find((p) => p.bar.date === selectedDate) ?? points.at(-1)

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }
    const text = await file.text()
    const parsed = parseLocalPriceSeries(file.name, text)
    if (!parsed.ok) {
      setParseError(parsed.error)
      return
    }
    setParseError(null)
    setCustomSeries({ symbol: parsed.symbol, fileName: file.name, bars: parsed.bars })
    setSelectedDate(parsed.bars.at(-1)?.date ?? '')
    const currentSymbols = model.workspace.openChartSymbols ?? []
    if (!currentSymbols.includes(parsed.symbol)) {
      model.actions.update({ openChartSymbols: [...currentSymbols, parsed.symbol] })
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base font-semibold tracking-tight text-foreground">
              {displaySymbol}
            </span>
            <span className="text-xs text-muted-foreground">
              {customSeries
                ? customSeries.fileName
                : `${SAMPLE_SERIES_META.market} · ${SAMPLE_SERIES_META.currency}`}
            </span>
            <Badge variant="outline">
              {customSeries
                ? t('investment.chart.csvSource', 'Local CSV')
                : t('investment.chart.sampleBadge', 'Sample · Read-only')}
            </Badge>
            {revision ? <Badge variant="secondary">{revision}</Badge> : null}
          </div>
          <div className="flex flex-wrap items-baseline gap-2 font-mono tabular-nums">
            <span className="text-lg font-semibold text-foreground">${lastClose.toFixed(2)}</span>
            <span
              className={
                positive
                  ? 'text-xs font-medium text-status-success'
                  : 'text-xs font-medium text-destructive'
              }
            >
              {positive ? '+' : ''}
              {returnPct.toFixed(2)}%
            </span>
            <span className="font-sans text-xs text-muted-foreground">
              {customSeries
                ? `${bars.length} ${t('investment.chart.sessions', 'sessions')}`
                : SAMPLE_SERIES_META.rangeLabel}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json"
            className="hidden"
            onChange={(event) => void handleFileChange(event)}
          />
          <Button
            type="button"
            size="sm"
            variant={openCsvOnMount && !customSeries ? 'default' : 'outline'}
            onClick={() => fileInputRef.current?.click()}
          >
            <FileSpreadsheet className="size-3.5" />
            {t('investment.chart.openCsv', 'Open CSV')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={showRows ? 'secondary' : 'outline'}
            aria-pressed={showRows}
            onClick={() => setShowRows((prev) => !prev)}
          >
            <Table2 className="size-3.5" />
            {t('investment.chart.rows', 'Rows')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              model.openObject(
                { kind: 'chart', objectId: displaySymbol, label: displaySymbol },
                'compare',
                { kind: 'user' }
              )
            }
          >
            <GitCompare className="size-3.5" />
            {t('investment.chart.compare', 'Compare')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-open-source-details="true"
            onClick={() => {
              const store = useAppStore.getState()
              store.setRightSidebarTab('source-details')
              store.setRightSidebarOpen(true)
            }}
          >
            <Info className="size-3.5" />
            {t('rightSidebar.sourceDetails', 'Source details')}
          </Button>
        </div>
      </div>

      {parseError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {parseError}
        </p>
      ) : null}

      <div className="rounded-md border border-border bg-card p-3">
        <svg
          viewBox="0 0 600 185"
          className="h-48 w-full overflow-visible"
          role="img"
          aria-label={t('investment.chart.ariaLabel', '{{symbol}} price chart', {
            symbol: displaySymbol
          })}
        >
          <line x1="20" y1="36" x2="580" y2="36" className="stroke-border" strokeDasharray="3 3" />
          <line x1="20" y1="98" x2="580" y2="98" className="stroke-border" strokeDasharray="3 3" />
          <line x1="20" y1="160" x2="580" y2="160" className="stroke-border" />
          <polyline
            fill="none"
            className="stroke-foreground"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polyline}
          />
          {points.map((pt) => {
            const isSelected = pt.bar.date === activeBar?.date
            return (
              <g key={pt.bar.date}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 4.5 : 2.5}
                  className={
                    isSelected
                      ? 'cursor-pointer fill-status-success stroke-background'
                      : 'cursor-pointer fill-muted-foreground/60 hover:fill-foreground'
                  }
                  strokeWidth={isSelected ? 2 : 0}
                  onClick={() => setSelectedDate(pt.bar.date)}
                />
              </g>
            )
          })}
          {eventPoint ? (
            <line
              x1={eventPoint.x}
              y1="20"
              x2={eventPoint.x}
              y2="160"
              className="stroke-status-success/50"
              strokeDasharray="3 3"
            />
          ) : null}
        </svg>

        {activeBar ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-foreground">
              <span>{activeBar.date}</span>
              <span>
                {t('investment.chart.closeReadout', 'Close ${{price}}', {
                  price: activeBar.close.toFixed(2)
                })}
              </span>
              <span className="text-muted-foreground">
                {t('investment.chart.volReadout', 'Vol {{volume}}', {
                  volume: activeBar.volume.toLocaleString(locale)
                })}
              </span>
            </div>
            {!customSeries && activeBar.date === SAMPLE_SERIES_META.eventDate ? (
              <span className="text-2xs text-muted-foreground">
                {t(
                  'investment.chart.eventBanner',
                  'Event {{eventDate}} · Published {{publishedAt}} (no look-ahead)',
                  {
                    eventDate: SAMPLE_SERIES_META.eventDate,
                    publishedAt: SAMPLE_SERIES_META.publishedAt
                  }
                )}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {showRows ? (
        <div className="max-h-60 overflow-y-auto rounded-md border border-border scrollbar-sleek">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead className="sticky top-0 border-b border-border bg-muted text-muted-foreground">
              <tr>
                <th className="px-3 py-1.5 font-medium">{t('investment.chart.colDate', 'Date')}</th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t('investment.chart.colOpen', 'Open')}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t('investment.chart.colHigh', 'High')}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t('investment.chart.colLow', 'Low')}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t('investment.chart.colClose', 'Close')}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t('investment.chart.colVolume', 'Volume')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {bars.map((bar) => (
                <tr
                  key={bar.date}
                  className={
                    bar.date === activeBar?.date
                      ? 'cursor-pointer bg-accent text-foreground'
                      : 'cursor-pointer hover:bg-accent/50'
                  }
                  onClick={() => setSelectedDate(bar.date)}
                >
                  <td className="px-3 py-1.5">{bar.date}</td>
                  <td className="px-3 py-1.5 text-right">{bar.open.toFixed(2)}</td>
                  <td className="px-3 py-1.5 text-right">{bar.high.toFixed(2)}</td>
                  <td className="px-3 py-1.5 text-right">{bar.low.toFixed(2)}</td>
                  <td className="px-3 py-1.5 text-right font-medium">{bar.close.toFixed(2)}</td>
                  <td className="px-3 py-1.5 text-right text-muted-foreground">
                    {bar.volume.toLocaleString(locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
