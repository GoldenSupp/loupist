import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { lazy, Suspense, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Bookmark, ChartNoAxesCombined, FileSpreadsheet, RotateCcw, Table2 } from 'lucide-react'
import { feedStatus, supports } from '../../../../shared/chart'
import { intervals, studies } from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { ChartTools } from './ChartTools'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import type { InvestmentModel } from './investment-context'
import {
  CHART_PRESETS_KEY,
  DEFAULT_CHART_PRESET_PREFS,
  useInvestmentViewPrefs
} from './investment-view-prefs'
import { parseLocalPriceSeries } from './local-price-series-parser'
import { useChart } from './use-chart'
import { ChartTable, Legend } from './ChartPrices'
import { ChartReplay } from './ChartReplay'
import { ChartCitation } from './ChartCitation'
import type { Tool } from './ChartCanvas'
import { lookupChartCatalogMeta } from './watch-display'

const Canvas = lazy(() => import('./ChartCanvas'))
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
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [presetPrefs, setPresetPrefs] = useInvestmentViewPrefs(
    CHART_PRESETS_KEY,
    DEFAULT_CHART_PRESET_PREFS
  )
  const { workspace, host, kind } = model.scope
  const api = host === 'local' && kind === 'project' ? window.api?.assets : undefined
  const pinned = openCsvOnMount ? undefined : revision
  const { state, error, setError, now, selector, fail, run } = useChart(
    api,
    workspace,
    symbol,
    pinned
  )
  const [tool, setTool] = useState<Tool>('pan')
  const [agents, setAgents] = useState(true)
  const [table, setTable] = useState(false)
  const [hover, setHover] = useState(-1)
  const [note, setNote] = useState('')
  const [dismissed, setDismissed] = useState('')
  const [cursor, setCursor] = useState<number>()
  const anchor = useRef<number | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const catalogMeta = useMemo(() => lookupChartCatalogMeta(symbol, locale), [locale, symbol])
  if (!api) {
    return (
      <p className="p-4">
        {t('investment.chart.local', 'Charts require a local project or folder workspace.')}
      </p>
    )
  }
  if (!state) {
    return <p className="p-4">{error || t('investment.chart.loading', 'Loading chart…')}</p>
  }
  const snapshot = state.selection?.id === dismissed ? undefined : state.selection
  const data = pinned && snapshot ? snapshot : state
  const { tf, bars, drawings } = data
  const selected = snapshot?.tf === tf ? snapshot : undefined
  const availableVolume = bars.every((b) => b.volume != null)
  const closeOnly = bars.some((b) => b.open == null)
  async function load(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      setError(t('investment.chart.large', 'File exceeds 2 MiB.'))
      return
    }
    const result = parseLocalPriceSeries(file.name, await file.text())
    if (!result.ok) {
      setError(result.error)
      return
    }
    const objectId = `${result.symbol}-CSV`
    await api?.chart({
      selector,
      objectId,
      command: {
        action: 'load',
        tf: '1D',
        source: `Local CSV · ${result.symbol}`,
        bars: result.bars
      }
    })
    model.openObject({ kind: 'chart', objectId })
  }
  function select(index: number, extend: boolean) {
    if (!bars.length || pinned) {
      return
    }
    const i = Math.min(Math.max(0, index), bars.length - 1)
    if (!extend || anchor.current == null) {
      anchor.current = extend ? (cursor ?? bars.length - 1) : i
    }
    const start = Math.min(anchor.current, bars.length - 1)
    setCursor(i)
    setHover(i)
    run({
      action: 'select',
      from: bars[Math.min(i, start)].timestamp,
      to: bars[Math.max(i, start)].timestamp,
      revision: data.revision,
      tf
    })
  }
  function key(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.nativeEvent.isComposing) {
      return
    }
    if (e.key === 'Escape') {
      setTool('pan')
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      select((cursor ?? bars.length - 1) + (e.key === 'ArrowLeft' ? -1 : 1), e.shiftKey)
    }
  }
  const rawStatus = pinned ? 'Snapshot' : state.sample ? 'Sample' : feedStatus(state.feed, now)
  const statusLabel =
    rawStatus === 'Snapshot'
      ? t('investment.chart.status.snapshot', 'Snapshot')
      : rawStatus === 'Sample'
        ? t('investment.chart.status.sample', 'Sample')
        : rawStatus === 'Live'
          ? t('investment.chart.status.live', 'Live')
          : rawStatus === 'Stale'
            ? t('investment.chart.status.stale', 'Delayed')
            : rawStatus === 'Reconnecting'
              ? t('investment.chart.status.reconnecting', 'Reconnecting')
              : rawStatus
  const trimmedSource =
    !catalogMeta && data.source.startsWith(`${symbol} · `)
      ? data.source.slice(symbol.length + 3)
      : data.source
  const sourceLabel = [catalogMeta?.companyName, catalogMeta?.exchange, trimmedSource]
    .filter(Boolean)
    .join(' · ')
  const applyPreset = (saved: readonly string[]): void => {
    for (const study of studies) {
      const want = saved.includes(study) && (study !== 'VOL' || availableVolume)
      if (data.studies.includes(study) !== want) {
        run({ action: 'indicator', study, enabled: want })
      }
    }
  }
  return (
    <div
      className="flex min-h-0 flex-1 flex-col outline-none focus-visible:ring-1 focus-visible:ring-ring"
      tabIndex={0}
      aria-label={t('investment.chart.keys', 'Chart. Shift and arrow keys select bars.')}
      onKeyDown={key}
      onPointerDownCapture={(e) => {
        if (!(e.target instanceof HTMLInputElement)) {
          e.currentTarget.focus({ preventScroll: true })
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <strong className="max-w-48 truncate font-mono text-sm">
          {catalogMeta?.companyName && catalogMeta.companyName !== symbol
            ? `${catalogMeta.companyName} · ${symbol}`
            : symbol}
        </strong>
        <span className="hidden max-w-56 truncate text-xs text-muted-foreground @xl:block">
          {sourceLabel}
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 text-2xs ${
            rawStatus === 'Live'
              ? 'text-status-success'
              : rawStatus === 'Stale' || rawStatus === 'Reconnecting'
                ? 'text-status-warning-text'
                : 'text-muted-foreground'
          }`}
        >
          {statusLabel}
        </span>
        <div className="ml-auto flex items-center gap-1">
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
                    void load(f).catch(fail)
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
          <Button
            size="toolbar"
            aria-pressed={table}
            variant={table ? 'secondary' : 'ghost'}
            onClick={() => setTable(!table)}
          >
            <Table2 />
            {tf === '1D'
              ? t('investment.chart.daily', 'Daily prices')
              : t('investment.chart.prices', 'Prices')}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1">
        {intervals.map((value) => (
          <Button
            size="toolbar"
            key={value}
            variant={tf === value ? 'secondary' : 'ghost'}
            disabled={!!pinned || (!state.sample && !supports(data.resolution, value))}
            aria-pressed={tf === value}
            onClick={() => {
              setCursor(undefined)
              anchor.current = undefined
              setHover(-1)
              run({ action: 'timeframe', tf: value })
            }}
          >
            {value}
          </Button>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="toolbar" variant="ghost" disabled={!!pinned || closeOnly}>
              <ChartNoAxesCombined />
              {t('investment.chart.indicators', 'Indicators')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {studies.map((study) => (
              <DropdownMenuCheckboxItem
                key={study}
                checked={data.studies.includes(study)}
                disabled={study === 'VOL' && !availableVolume}
                onCheckedChange={(enabled) => run({ action: 'indicator', study, enabled })}
              >
                {study}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setPresetPrefs({ savedStudies: [...data.studies] })}>
              <Bookmark className="size-3.5" />
              {t('investment.chart.savePreset', 'Save current as preset')}
            </DropdownMenuItem>
            {presetPrefs.savedStudies ? (
              <>
                <DropdownMenuItem onSelect={() => applyPreset(presetPrefs.savedStudies ?? [])}>
                  <ChartNoAxesCombined className="size-3.5" />
                  {t('investment.chart.applyPreset', 'Apply preset ({{count}})', {
                    count: presetPrefs.savedStudies.length
                  })}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPresetPrefs({ savedStudies: null })}>
                  <RotateCcw className="size-3.5" />
                  {t('investment.chart.clearPreset', 'Clear saved preset')}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="toolbar"
          variant={agents ? 'secondary' : 'ghost'}
          aria-pressed={agents}
          onClick={() => setAgents(!agents)}
        >
          {t('investment.chart.agents', 'Agents')} ·{' '}
          {drawings.filter((d) => d.author === 'agent').length}
        </Button>
        {tool === 'text' && (
          <Input
            className="h-7 w-40"
            aria-label={t('investment.chart.callout', 'Callout text')}
            placeholder={t('investment.chart.callout', 'Callout text')}
            value={note}
            maxLength={120}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="px-3 text-xs text-destructive">
          {error}
        </p>
      )}
      <Legend data={data} index={hover} />
      {closeOnly && (
        <p className="px-3 py-1 text-xs text-muted-foreground">
          {t('investment.chart.closeOnly', 'Close only · Import complete OHLC rows for candles.')}
        </p>
      )}
      {!availableVolume && !closeOnly && (
        <p className="px-3 text-xs text-muted-foreground">
          {t(
            'investment.chart.volumeUnavailable',
            'Volume unavailable for some bars. VOL is hidden.'
          )}
        </p>
      )}
      {!bars.length ? (
        <p className="flex-1 p-4 text-xs text-muted-foreground">
          {t('investment.chart.empty', 'Import a CSV price file to view bars.')}
        </p>
      ) : table || closeOnly ? (
        <ChartTable data={data} choose={select} />
      ) : (
        <div className="flex min-h-0 flex-1">
          {!pinned && <ChartTools tool={tool} setTool={setTool} run={run} />}
          <Suspense
            fallback={
              <div className="p-3">{t('investment.chart.candles', 'Loading candles…')}</div>
            }
          >
            <Canvas
              key={tf}
              data={data}
              tool={tool}
              note={note}
              agents={agents}
              range={selected ? [selected.from, selected.to] : undefined}
              hover={setHover}
              run={run}
              reset={() => {
                setTool('pan')
                setNote('')
              }}
            />
          </Suspense>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 border-t px-3 py-1 text-2xs text-muted-foreground">
        <span className="truncate">
          {tool !== 'pan'
            ? tool === 'select'
              ? t('investment.chart.selectHint', 'Drag across bars or use Shift + arrows')
              : tool === 'trend' || tool === 'zone'
                ? t('investment.chart.twoPrices', 'Drag between two prices')
                : t('investment.chart.place', 'Click to place')
            : snapshot
              ? t('investment.chart.version', '{{total}} bars · v{{version}}', {
                  total: bars.length,
                  version: data.revision
                })
              : [...data.events, ...drawings.flatMap((d) => (agents && d.event ? [d.event] : []))]
                  .map((e) => (e.eventDate ? `${e.text} (${e.eventDate})` : e.text))
                  .join(' · ') ||
                t('investment.chart.bars', '{{total}} bars', { total: bars.length })}
        </span>
        <span className="shrink-0">{t('investment.chart.credit', 'KLineChart')}</span>
      </div>
      {snapshot && (
        <ChartCitation
          model={model}
          snapshot={snapshot}
          state={state}
          pinned={!!pinned}
          hide={() => setDismissed(snapshot.id)}
        />
      )}
    </div>
  )
}
