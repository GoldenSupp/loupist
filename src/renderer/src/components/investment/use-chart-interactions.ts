import { useMemo, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { ChartView } from '../../../../shared/chart'
import type { ChartLayout } from '../../../../shared/rpc-contract/chart-params'
import type { RunChart } from './chart-studies'
import type { ChartGestures, Magnet, Tool } from './chart-viewport'
import { priceScale, seriesMode } from './chart-series'

export function useChartInteractions(
  data: ChartView | undefined,
  candles: boolean,
  pinned: boolean,
  run: RunChart,
  onError: (message: string) => void
) {
  const [tool, choose] = useState<Tool>('pan')
  const [magnet, setMagnet] = useState<Magnet>('normal')
  const [note, setNote] = useState('')
  const [agents, setAgents] = useState(true)
  const [selected, select] = useState<string>()
  const [agent, hoverAgent] = useState<string>()
  const [local, setLocal] = useState<ChartLayout>()
  const saved = pinned && local ? local : data?.layout
  const series = seriesMode(saved?.series, candles, pinned)
  const bars = data?.bars
  const scale = useMemo(
    () => priceScale(saved?.scale, bars ?? [], series),
    [saved?.scale, bars, series]
  )
  const layout = useMemo(() => ({ ...saved, series, scale }), [saved, series, scale])
  const changeLayout = useLatestHandler((patch: ChartLayout, rollback?: () => void) => {
    if (!data) {
      return
    }
    const next = { ...saved, ...patch }
    if (pinned) {
      setLocal(next)
    } else {
      run(
        { action: 'layout', layout: next, layoutRevision: data.layoutRevision },
        undefined,
        (message) => {
          rollback?.()
          onError(message)
        }
      )
    }
  })
  const setTool = useLatestHandler((tool: Tool) => {
    choose(tool)
    select(undefined)
    hoverAgent(undefined)
    setNote('')
  })
  const gestures: ChartGestures = {
    select,
    hoverAgent,
    reset: () => setTool('pan'),
    resize: (panes, rollback) => changeLayout({ panes }, rollback),
    commit: (command, rollback) => {
      run(
        command,
        ({ state }) => {
          if (command.action === 'draw') {
            select(state?.drawings.at(-1)?.id)
          }
          if (command.action === 'draw-delete' || command.action === 'draw-dismiss') {
            select(undefined)
          }
        },
        (message) => {
          rollback?.()
          onError(message)
        }
      )
    }
  }
  const drawing = data?.drawings.find((d) => d.id === selected && (d.author === 'user' || agents))
  const hovered = agents && !drawing ? data?.drawings.find((d) => d.id === agent) : undefined
  return {
    tool,
    setTool,
    magnet,
    setMagnet,
    note,
    setNote,
    agents,
    setAgents,
    drawing,
    hovered,
    gestures,
    layout,
    changeLayout,
    scaleFallback: !!saved?.scale && saved.scale !== scale
  }
}
