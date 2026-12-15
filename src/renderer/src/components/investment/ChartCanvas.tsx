import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { chartCoverage, supportsStudy, type ChartView } from '../../../../shared/chart'
import type { ChartCommand, Drawing } from '../../../../shared/rpc-contract/chart-params'
import { mountChart, paint } from './chart-engine'

export type Tool = 'pan' | 'select' | 'level' | 'ray' | 'zone' | 'trend' | 'text'
type Anchor = Drawing['points'][number]
export default function ChartCanvas({
  data,
  line,
  tool,
  note,
  agents,
  range,
  hover,
  run,
  reset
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
}) {
  const t = useTranslate()
  const initial = useRef({ data, hover, line })
  const root = useRef<HTMLDivElement>(null)
  const engine = useRef<ReturnType<typeof mountChart> | null>(null)
  const [preview, setPreview] = useState<[Anchor, Anchor]>()
  const redraw = useRef(() => {})
  const { bars, tf, studies } = data
  useLayoutEffect(() => {
    const handle = mountChart(
      root.current!,
      initial.current.data,
      initial.current.line,
      initial.current.hover,
      () => redraw.current()
    )
    engine.current = handle
    return () => {
      handle.destroy()
      engine.current = null
    }
  }, [])
  useLayoutEffect(() => {
    engine.current?.update(bars)
  }, [bars])
  useLayoutEffect(() => {
    const chart = engine.current!.chart
    const coverage = chartCoverage(bars)
    const enabled = studies.filter((s) => supportsStudy(s, coverage))
    for (const indicator of chart.getIndicators()) {
      if (!enabled.some((s) => s === indicator.name)) {
        chart.removeIndicator({ id: indicator.id })
      }
    }
    for (const name of enabled) {
      if (chart.getIndicators({ name }).length) {
        continue
      }
      const price = ['MA', 'EMA', 'BOLL'].includes(name)
      const paneId = price ? 'candle_pane' : `study-${name}`
      chart.createIndicator(
        { name, paneId, ...(name === 'RSI' ? { calcParams: [14] } : {}) },
        price
      )
      if (!price) {
        chart.setPaneOptions({ id: paneId, height: name === 'VOL' ? 82 : 100, minHeight: 55 })
      }
    }
  }, [studies, bars])
  useLayoutEffect(() => {
    redraw.current = () => {
      const chart = engine.current?.chart
      if (!chart || !root.current) {
        return
      }
      const draft: Drawing | undefined =
        preview && (tool === 'trend' || tool === 'zone')
          ? { id: 'draft', kind: tool, author: 'user', points: preview, action: 'draw' }
          : undefined
      paint(
        chart,
        root.current,
        draft ? { ...data, drawings: [...data.drawings, draft] } : data,
        agents,
        preview && tool === 'select' ? [preview[0].timestamp, preview[1].timestamp] : range
      )
    }
    redraw.current()
  }, [data, agents, preview, tool, range])
  function point(event: PointerEvent<HTMLDivElement>): Anchor | undefined {
    const chart = engine.current?.chart
    const rect = event.currentTarget.getBoundingClientRect()
    const points = chart?.convertFromPixel([
      { x: event.clientX - rect.left, y: event.clientY - rect.top }
    ])
    const p = Array.isArray(points) ? points[0] : points
    if (p?.dataIndex === undefined || p.value === undefined) {
      return
    }
    return {
      timestamp: bars[Math.max(0, Math.min(bars.length - 1, p.dataIndex))].timestamp,
      value: Number(p.value.toFixed(Math.max(6, chart?.getSymbol()?.pricePrecision ?? 0)))
    }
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
    <div className="relative min-h-0 min-w-0 flex-1" onMouseLeave={() => hover(-1)}>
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
    </div>
  )
}
