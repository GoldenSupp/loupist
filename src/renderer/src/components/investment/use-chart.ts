import { useEffect, useState, useRef } from 'react'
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
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Chart unavailable')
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
      } catch (e) {
        pending = false
        if (live) {
          fail(e)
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
  const received = state?.feed?.received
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

  const run = (command: ChartCommand) => {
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
        }
      })
      .catch((e) => {
        if (id === generation.current) {
          fail(e)
        }
      })
  }

  return { state, error, setError, now, selector, fail, run }
}
