import { useTranslate } from '@/i18n/use-translate'
import { lazy, Suspense, useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { chartCoverage } from '../../../../shared/chart'
import { supportsStudy, type StudyInstance } from '../../../../shared/chart-compute'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { ChartTools } from './ChartTools'
import { ChartToolbar } from './ChartToolbar'
import { ChartStudyLegends } from './ChartStudyLegends'
import { ChartDataWindow } from './ChartDataWindow'
import { hasVisiblePlots, studyVisible, useChartReadout } from './chart-studies'
import type { PaneBounds } from './chart-viewport'
import { ChartHeader } from './ChartTitle'
import { useChartImport } from './ChartImport'
import type { InvestmentModel } from './investment-context'
import { useChart } from './use-chart'
import { ChartTable, Legend } from './ChartPrices'
import { ChartEmptyState } from './ChartEmptyState'
import { ChartStatusFooter } from './ChartStatusFooter'
import { ChartCitation } from './ChartCitation'
import type { Tool } from './ChartCanvas'
import { isEmptyChartObjectId } from './workspace-object-ref'

const Canvas = lazy(() => import('./ChartCanvas'))
const StudyPicker = lazy(() => import('./ChartStudyPicker'))
const StudySettings = lazy(() => import('./ChartStudySettings'))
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
  const [dataWindow, setDataWindow] = useState(false)
  const [picker, setPicker] = useState(false)
  const [editing, setEditing] = useState<{ study: StudyInstance; layoutRevision: number }>()
  const [preview, setPreview] = useState<StudyInstance>()
  const [panes, setPanes] = useState<Record<string, PaneBounds>>({})
  const [zoom, setZoom] = useState<string>()
  const [note, setNote] = useState('')
  const [dismissed, setDismissed] = useState('')
  const [cursor, setCursor] = useState<number>()
  const anchor = useRef<number | undefined>(undefined)
  const snapshot = state?.selection?.id === dismissed ? undefined : state?.selection
  const view = pinned && snapshot ? snapshot : state
  const data = useMemo(() => {
    if (!view || !preview || editing?.layoutRevision !== view.layoutRevision) {
      return view
    }
    return { ...view, studies: view.studies.map((s) => (s.id === preview.id ? preview : s)) }
  }, [editing, view, preview])
  const readout = useChartReadout(data)
  const { candles, volume } = useMemo(
    () => data?.coverage ?? chartCoverage(data?.bars ?? []),
    [data?.bars, data?.coverage]
  )
  const coverage = useMemo(() => ({ candles, volume }), [candles, volume])
  const send = useLatestHandler(run)
  const inspect = useCallback(() => setDataWindow(true), [])
  const edit = useLatestHandler((study: StudyInstance) => {
    if (data) {
      setPicker(false)
      setEditing({ study, layoutRevision: data.layoutRevision })
    }
  })
  const select = useLatestHandler((index: number, extend: boolean) => {
    if (!data?.bars.length) {
      return
    }
    const { bars, tf, revision, layoutRevision } = data
    const i = Math.min(Math.max(0, index), bars.length - 1)
    if (!extend || anchor.current == null) {
      anchor.current = extend ? (cursor ?? bars.length - 1) : i
    }
    const start = Math.min(anchor.current, bars.length - 1)
    setCursor(i)
    readout.hover(i)
    if (pinned) {
      return
    }
    run({
      action: 'select',
      from: bars[Math.min(i, start)].timestamp,
      to: bars[Math.max(i, start)].timestamp,
      revision,
      layoutRevision,
      tf
    })
  })
  const cite = useLatestHandler((timestamp: number) => {
    const index = data?.bars.findIndex((bar) => bar.timestamp === timestamp) ?? -1
    if (index === -1) {
      setError(t('investment.chart.selectAgain', 'The chart changed. Select the bars again.'))
      return
    }
    select(index, false)
  })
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
  const layoutRevision = data.layoutRevision
  const maximized =
    zoom &&
    data.studies.some(
      (s) =>
        s.paneId === zoom && studyVisible(s, tf) && supportsStudy(s, coverage) && hasVisiblePlots(s)
    )
      ? zoom
      : undefined
  const selected = snapshot?.tf === tf ? snapshot : undefined
  const line = preferLine || !coverage.candles
  function key(e: KeyboardEvent) {
    if (
      !(e.target instanceof Node) ||
      !e.currentTarget.contains(e.target) ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLElement && e.target.isContentEditable) ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.defaultPrevented ||
      e.nativeEvent.isComposing
    ) {
      return
    }
    if (e.key === '/' && !table && !pinned && bars.length) {
      e.preventDefault()
      e.stopPropagation()
      setPicker(true)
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
      <ChartHeader
        model={model}
        data={data}
        state={state}
        now={now}
        pinned={!!pinned}
        run={run}
        load={load}
        openCsvOnMount={openCsvOnMount}
      />
      {confirmation}
      <ChartToolbar
        data={data}
        coverage={coverage}
        pinned={!!pinned}
        line={line}
        table={table}
        agents={agents}
        setAgents={setAgents}
        dataWindow={dataWindow && !table}
        openPicker={() => setPicker(true)}
        toggleData={() => {
          readout.hover(-1)
          setDataWindow(!dataWindow)
        }}
        setView={(view) => {
          setTool('pan')
          readout.hover(-1)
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
          readout.hover(-1)
          run({ action: 'timeframe', tf: value })
        }}
      />
      <Suspense fallback={null}>
        {picker && !pinned && (
          <StudyPicker
            state={state}
            coverage={coverage}
            run={run}
            edit={edit}
            close={() => setPicker(false)}
            initialTab="all"
          />
        )}
        {editing && !pinned && (
          <StudySettings
            {...editing}
            coverage={coverage}
            stale={editing.layoutRevision !== layoutRevision}
            run={run}
            preview={setPreview}
            close={() => {
              setEditing(undefined)
              setPreview(undefined)
            }}
          />
        )}
      </Suspense>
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
      <Legend data={data} readout={readout} />
      {!!bars.length && !table && !coverage.candles && (
        <p className="px-3 py-1 text-xs text-muted-foreground">
          {t(
            'investment.chart.lineHint',
            'Showing closing prices. Candles need open, high and low for every bar.'
          )}
        </p>
      )}
      {!!bars.length && !table && !coverage.volume && (
        <p className="px-3 text-xs text-muted-foreground">
          {t(
            'investment.study.volumeMissing',
            'Some bars lack volume. Indicators that use volume are hidden.'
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
        <div className="flex min-h-72 min-w-0 flex-1 flex-col has-[aside]:min-h-112 @3xl:flex-row @3xl:has-[aside]:min-h-72">
          <div className="flex min-h-56 min-w-0 flex-1">
            {!pinned && <ChartTools tool={tool} setTool={setTool} run={send} />}
            <Suspense
              fallback={
                <div className="p-3">{t('investment.chart.loading', 'Loading chart…')}</div>
              }
            >
              <Canvas
                data={data}
                coverage={coverage}
                pinned={!!pinned}
                maximized={maximized}
                onPanes={setPanes}
                onValues={readout.receive}
                line={line}
                tool={tool}
                note={note}
                agents={agents}
                range={selected ? [selected.from, selected.to] : undefined}
                hover={(i) => {
                  if (i >= 0 || !dataWindow) {
                    readout.hover(i)
                  }
                }}
                run={run}
                reset={() => {
                  setTool('pan')
                  setNote('')
                }}
              >
                <ChartStudyLegends
                  tf={tf}
                  studies={data.studies}
                  layoutRevision={layoutRevision}
                  captured={!!data.studyValues}
                  coverage={coverage}
                  panes={panes}
                  store={readout.store}
                  maximized={maximized}
                  pinned={!!pinned}
                  maximize={setZoom}
                  onError={setError}
                  run={send}
                  edit={edit}
                  inspect={inspect}
                  cite={cite}
                />
              </Canvas>
            </Suspense>
          </div>
          {dataWindow && (
            <ChartDataWindow
              data={data}
              coverage={coverage}
              pinned={!!pinned}
              readout={readout}
              cite={cite}
              close={() => {
                setDataWindow(false)
                readout.hover(-1)
              }}
            />
          )}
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
          key={snapshot.id}
          model={model}
          snapshot={snapshot}
          scopeKey={state.scopeKey}
          pinned={!!pinned}
          hide={() => setDismissed(snapshot.id)}
        />
      )}
    </div>
  )
}
