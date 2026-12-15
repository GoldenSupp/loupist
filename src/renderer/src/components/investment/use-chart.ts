import { useEffect, useState, useRef, useEffectEvent } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { ChartState } from '../../../../shared/chart'
import type { DesktopAssets } from '../../../../shared/desktop-assets'
import type { ChartCommand } from '../../../../shared/rpc-contract/chart-params'
import { isEmptyChartObjectId } from './workspace-object-ref'

export function useChart(
  api: DesktopAssets | undefined,
  workspace: string,
  symbol: string,
  pinned?: string
) {
  const t = useTranslate()
  const [state, setState] = useState<ChartState>()
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)

  const generation = useRef(0)
  const selector = `id:${workspace}`
  const accept = (next?: ChartState) => {
    if (next) {
      setState((prev) => (prev && prev.cursor >= next.cursor ? prev : next))
    }
  }
  const readFailed = useEffectEvent(() =>
    setError(
      pinned
        ? t(
            'investment.chart.snapshotUnavailable',
            'This chart citation is unavailable. Open the latest chart instead.'
          )
        : t(
            'investment.chart.readFailed',
            'Could not open this chart. Check the workspace and chart name.'
          )
    )
  )
  useEffect(() => {
    function invalidate() {
      generation.current++
    }
    invalidate()
    setState(undefined)
    setError('')
    if (!api || isEmptyChartObjectId(symbol)) {
      return
    }
    let live = true
    let observed = -1
    let pending = false
    async function refresh() {
      if (pending) {
        return
      }
      pending = true
      try {
        const result = await api?.chart({
          selector,
          objectId: symbol,
          command: { action: 'read-selection', revision: pinned }
        })
        pending = false
        if (!live || !result?.state) {
          return
        }
        const latest = result.current ?? result.state
        accept(result.current ? { ...latest, selection: result.state.selection } : result.state)
        if (latest.cursor < observed) {
          void refresh()
        }
      } catch {
        pending = false
        if (live) {
          readFailed()
        }
      }
    }
    const stop = api.onChartChanged((n) => {
      if (n.workspace === workspace && n.objectRef.id === symbol && n.cursor > observed) {
        observed = n.cursor
        void refresh()
      }
    })
    void refresh()
    return () => {
      invalidate()
      live = false
      stop()
    }
  }, [api, selector, symbol, pinned, workspace])
  const received = state?.sample ? undefined : state?.feed?.received
  const reconnecting = state?.feed?.reconnecting
  useEffect(() => {
    if (received === undefined || reconnecting || pinned) {
      return
    }
    let timer: number | undefined
    function sync() {
      window.clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const delay = (received ?? 0) + 30001 - time
      if (!document.hidden && delay > 0) {
        timer = window.setTimeout(() => setNow(Date.now()), delay)
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [received, reconnecting, pinned])

  const run = (command: ChartCommand, onSuccess?: () => void) => {
    if (!api || pinned || isEmptyChartObjectId(symbol)) {
      return
    }
    setError('')
    const id = generation.current
    void api
      .chart({ selector, objectId: symbol, command })
      .then((result) => {
        if (id === generation.current) {
          accept(result.state)
          onSuccess?.()
        }
      })
      .catch((e: unknown) => {
        if (id === generation.current) {
          if (e instanceof Error && e.message.includes('Drawing limit reached')) {
            setError(
              t('investment.chart.limit', 'Drawing limit reached. Remove a drawing and try again.')
            )
          } else if (command.action === 'select') {
            setError(t('investment.chart.selectAgain', 'The chart changed. Select the bars again.'))
          } else {
            setError(t('investment.chart.updateFailed', 'Could not update this chart. Try again.'))
          }
        }
      })
  }

  return { state, error, setError, now, selector, run }
}
