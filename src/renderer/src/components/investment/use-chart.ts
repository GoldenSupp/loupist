import { useEffect, useState } from 'react'
import type { ChartState } from '../../../../shared/chart'
import type { DesktopAssets } from '../../../../shared/desktop-assets'
import type { ChartCommand } from '../../../../shared/rpc-contract/chart-params'

export function useChart(
  api: DesktopAssets | undefined,
  workspace: string,
  symbol: string,
  pinned?: string
) {
  const [state, setState] = useState<ChartState>()
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)

  const selector = `id:${workspace}`
  const accept = (next?: ChartState) => {
    if (next) {
      setState((prev) => (prev && prev.cursor >= next.cursor ? prev : next))
    }
  }
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Chart unavailable')
  useEffect(() => {
    if (!api) {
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
        if (!live || !result?.state) {
          return
        }
        accept(result.state)
        pending = false
        if (result.state.cursor < observed) {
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
      live = false
      stop()
    }
  }, [api, selector, symbol, pinned, workspace])
  const streaming = !!state?.feed
  useEffect(() => {
    if (!streaming) {
      return
    }
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [streaming])

  const run = (command: ChartCommand) => {
    if (!api || pinned) {
      return
    }
    setError('')
    void api
      .chart({ selector, objectId: symbol, command })
      .then((result) => accept(result.state))
      .catch(fail)
  }

  return { state, error, setError, now, selector, fail, run }
}
