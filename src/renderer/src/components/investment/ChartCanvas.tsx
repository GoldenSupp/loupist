import {
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode
} from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { ChartCoverage, ChartView } from '../../../../shared/chart'
import { supportsStudy } from '../../../../shared/chart-compute'
import type { ChartCommand, Drawing } from '../../../../shared/rpc-contract/chart-params'
import { mountChart } from './chart-engine'
import { studyVisible, hasVisiblePlots } from './chart-studies'
import type { StudyErrors } from './chart-compute.worker'
import { ChartStudyClient } from './chart-study-client'
import {
  barChange,
  type Anchor,
  type ChartViewportAdapter,
  type PaneBounds,
  type StudyValues
} from './chart-viewport'

export type Tool = 'pan' | 'select' | 'level' | 'ray' | 'zone' | 'trend' | 'text'
export default function ChartCanvas({
  data,
  line,
  tool,
  note,
  agents,
  range,
  hover,
  run,
  reset,
  pinned,
  maximized,
  onPanes,
  onValues,
  coverage,
  children
}: {
  data: ChartView
  line: boolean
  tool: Tool
  note: string
  agents: boolean
  range?: [number, number]
  hover: (i: number) => void
  run: (c: ChartCommand) => void
  reset: () => void
  pinned: boolean
  maximized?: string
  onPanes: (panes: Record<string, PaneBounds>) => void
  onValues: (values: StudyValues, errors: StudyErrors) => void
  coverage: ChartCoverage
  children?: ReactNode
}) {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const mounted = useRef<{
    viewport: ChartViewportAdapter
    client: ChartStudyClient
    previous?: ChartView
  } | null>(null)
  const [preview, setPreview] = useState<[Anchor, Anchor]>()
  const [failed, setFailed] = useState(false)
  const { tf, studies } = data
  const available = useMemo(
    () => studies.filter((s) => supportsStudy(s, coverage)),
    [studies, coverage]
  )
  const visible = useMemo(
    () =>
      available.filter(
        (s) => studyVisible(s, tf) && hasVisiblePlots(s) && (!pinned || !!data.studyValues?.[s.id])
      ),
    [available, tf, pinned, data.studyValues]
  )
  const count = visible.filter((s) => s.paneId !== 'candle_pane').length
  const reportHover = useEffectEvent(hover)
  const reportPanes = useEffectEvent(onPanes)
  const reportValues = useEffectEvent(onValues)

  useLayoutEffect(() => {
    const viewport = mountChart(
      root.current!,
      (index) => reportHover(index),
      (panes) => reportPanes(panes)
    )
    const client = new ChartStudyClient(
      (rows, pending, errors) => {
        viewport.setValues(rows, pending)
        reportValues(rows, errors)
      },
      () => setFailed(true)
    )
    mounted.current = { viewport, client }
    return () => {
      client.stop()
      viewport.destroy()
      mounted.current = null
    }
  }, [])
  useLayoutEffect(() => {
    const current = mounted.current!
    const change = barChange(current.previous, data)
    current.viewport.update(data, change, line, visible, maximized)
    current.client.update(data, change, available, pinned)
    current.previous = data
  }, [data, line, available, visible, maximized, pinned])
  useLayoutEffect(() => {
    const draft: Drawing | undefined =
      preview && (tool === 'trend' || tool === 'zone')
        ? { id: 'draft', kind: tool, author: 'user', points: preview, action: 'draw' }
        : undefined
    mounted.current?.viewport.paint({
      data,
      agents,
      draft,
      range: preview && tool === 'select' ? [preview[0].timestamp, preview[1].timestamp] : range
    })
  }, [data, agents, preview, tool, range])

  function point(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return mounted.current?.viewport.point(
      event.clientX - rect.left,
      event.clientY - rect.top,
      tool === 'select'
    )
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const end = point(event)
    setPreview(undefined)
    if (!end || !preview || tool === 'pan') {
      return
    }
    const start = preview[0]
    if (tool === 'select') {
      run({
        action: 'select',
        tf,
        revision: data.revision,
        layoutRevision: data.layoutRevision,
        from: Math.min(start.timestamp, end.timestamp),
        to: Math.max(start.timestamp, end.timestamp)
      })
    } else {
      run({
        action: 'draw',
        kind: tool,
        points: tool === 'zone' || tool === 'trend' ? [start, end] : [start],
        text: tool === 'text' ? note.trim() || t('investment.chart.note', 'Note') : undefined
      })
    }
    reset()
  }
  return (
    <div
      className="min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-sleek"
      onMouseLeave={() => hover(-1)}
    >
      <div
        className="relative h-full"
        style={{ minHeight: maximized ? undefined : 180 + count * 102 }}
      >
        <div
          className="absolute inset-0"
          data-chart-canvas=""
          data-chart-style={line ? 'line' : 'candles'}
          ref={root}
        />
        {tool !== 'pan' && (
          <div
            className="absolute inset-0 z-10 touch-none cursor-crosshair"
            onPointerDown={(event) => {
              const p = point(event)
              if (!p || event.button !== 0) {
                return
              }
              event.currentTarget.setPointerCapture(event.pointerId)
              setPreview([p, p])
            }}
            onPointerMove={(event) => {
              if (preview) {
                const p = point(event)
                if (p) {
                  setPreview([preview[0], p])
                }
              }
            }}
            onPointerUp={finish}
            onPointerCancel={() => setPreview(undefined)}
          />
        )}
        {children}
        {failed && !pinned && (
          <p
            role="alert"
            className="absolute bottom-6 left-2 z-20 rounded-md bg-background px-2 py-1 text-xs text-destructive"
          >
            {t(
              'investment.chart.studyError',
              'Could not calculate indicators. Reopen the chart to try again.'
            )}
          </p>
        )}
      </div>
    </div>
  )
}
