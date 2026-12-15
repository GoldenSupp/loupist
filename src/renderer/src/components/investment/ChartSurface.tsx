import { useTranslate } from '@/i18n/use-translate'
import { lazy, Suspense, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { chartCoverage, feedStatus } from '../../../../shared/chart'
import { isChartReplay } from '../../../../shared/chart-sample'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { ChartTools } from './ChartTools'
import { ChartToolbar } from './ChartToolbar'
import { ChartTitle } from './ChartTitle'
import { useChartImport } from './ChartImport'
import type { InvestmentModel } from './investment-context'
import { useChart } from './use-chart'
import { ChartTable, Legend } from './ChartPrices'
import { ChartEmptyState } from './ChartEmptyState'
import { chartStatusLabel, ChartStatusFooter } from './ChartStatusFooter'
import { ChartReplay } from './ChartReplay'
import { ChartCitation } from './ChartCitation'
import type { Tool } from './ChartCanvas'
import { isEmptyChartObjectId } from './workspace-object-ref'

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
  const { workspace, host, kind } = model.scope
  const api = host === 'local' && kind === 'project' ? window.api?.assets : undefined
  const pinned = openCsvOnMount ? undefined : revision
  const { state, error, setError, now, selector, run } = useChart(api, workspace, symbol, pinned)
  const { load, confirmation } = useChartImport(model, api, selector, setError)
  const [preferLine, setPreferLine] = useState(false)
  const [tool, setTool] = useState<Tool>('pan')
  const [agents, setAgents] = useState(true)
  const [table, setTable] = useState(false)
  const [hover, setHover] = useState(-1)
  const [note, setNote] = useState('')
  const [dismissed, setDismissed] = useState('')
  const [cursor, setCursor] = useState<number>()
  const anchor = useRef<number | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const snapshot = state?.selection?.id === dismissed ? undefined : state?.selection
  const data = pinned && snapshot ? snapshot : state
  const coverage = useMemo(() => chartCoverage(data?.bars ?? []), [data?.bars])
  if (!api) {
    return (
      <p className="p-4">
        {t('investment.chart.local', 'Charts require a local project or folder workspace.')}
      </p>
    )
  }
  if (isEmptyChartObjectId(symbol)) {
    return (
      <>
        <ChartEmptyState
          model={model}
          openCsvOnMount={openCsvOnMount}
          error={error}
          onSelectFile={(file) => void load(file)}
        />
        {confirmation}
      </>
    )
  }
  if (!state || !data) {
    return (
      <div className="space-y-2 p-4">
        <p>{error || t('investment.chart.loading', 'Loading chart…')}</p>
        {pinned && error && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => model.openObject({ kind: 'chart', objectId: symbol })}
          >
            {t('investment.chart.openLatest', 'Open latest chart')}
          </Button>
        )}
      </div>
    )
  }
  const { tf, bars, drawings, revision: dataRevision } = data
  const selected = snapshot?.tf === tf ? snapshot : undefined
  const line = preferLine || !coverage.candles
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
      revision: dataRevision,
      tf
    })
  }
  function key(e: KeyboardEvent) {
    if (
      !(e.target instanceof Node) ||
      !e.currentTarget.contains(e.target) ||
      e.target instanceof HTMLInputElement ||
      e.nativeEvent.isComposing
    ) {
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
  const rawStatus = pinned
    ? 'Snapshot'
    : isChartReplay(data)
      ? 'Simulation'
      : state.sample
        ? 'Sample'
        : feedStatus(state.feed, now)
  const statusLabel = chartStatusLabel(t, rawStatus)
  return (
    <div
      className="flex min-h-0 flex-1 flex-col outline-none focus-visible:ring-1 focus-visible:ring-ring"
      tabIndex={0}
      aria-label={t('investment.chart.keys', 'Chart. Shift and arrow keys select bars.')}
      onKeyDown={key}
      onPointerDownCapture={(e) => {
        if (
          e.target instanceof Element &&
          e.currentTarget.contains(e.target) &&
          !e.target.closest('input, button')
        ) {
          e.currentTarget.focus({ preventScroll: true })
        }
      }}
    >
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
      {confirmation}
      <ChartToolbar
        data={data}
        coverage={coverage}
        pinned={!!pinned}
        line={line}
        table={table}
        agents={agents}
        setAgents={setAgents}
        setView={(view) => {
          setTool('pan')
          setHover(-1)
          if (view === 'prices') {
            setTable(!table)
          } else {
            setTable(false)
            setPreferLine(view === 'line')
          }
        }}
        setTimeframe={(value) => {
          setCursor(undefined)
          anchor.current = undefined
          setHover(-1)
          run({ action: 'timeframe', tf: value })
        }}
        run={run}
      />
      {tool === 'text' && (
        <Input
          className="mx-2 mt-1 h-7 w-40"
          aria-label={t('investment.chart.callout', 'Callout text')}
          placeholder={t('investment.chart.callout', 'Callout text')}
          value={note}
          maxLength={120}
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="px-3 text-xs text-destructive">
          {error}
        </p>
      )}
      <Legend data={data} index={hover} />
      {!!bars.length && !table && !coverage.candles && (
        <p className="px-3 py-1 text-xs text-muted-foreground">
          {t(
            'investment.chart.lineHint',
            'Showing closing prices. Candles need open, high and low for every bar.'
          )}
        </p>
      )}
      {!!bars.length && !table && !coverage.volume && coverage.candles && (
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
      ) : table ? (
        <ChartTable data={data} choose={pinned ? undefined : select} />
      ) : (
        <div className="flex min-h-72 min-w-0 flex-1">
          {!pinned && <ChartTools tool={tool} setTool={setTool} run={run} />}
          <Suspense
            fallback={<div className="p-3">{t('investment.chart.loading', 'Loading chart…')}</div>}
          >
            <Canvas
              key={`${tf}:${line}`}
              data={data}
              line={line}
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
      <ChartStatusFooter
        tool={tool}
        snapshot={!!snapshot}
        barsCount={bars.length}
        events={data.events}
        drawings={drawings}
        agents={agents}
        revision={dataRevision}
      />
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
