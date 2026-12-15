import { useTranslate } from '@/i18n/use-translate'
import { useEffect, useState, useEffectEvent, useMemo } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { isChartReplay, replayId, sampleMinutes } from '../../../../shared/chart-sample'
import type { ChartState } from '../../../../shared/chart'
import type { ChartCommand } from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'

export function ChartReplay({
  model,
  state,
  run
}: {
  model: InvestmentModel
  state: ChartState
  run: (c: ChartCommand, onSuccess?: () => void) => void
}) {
  const t = useTranslate()
  const [playing, setPlaying] = useState(false)
  const seq = state.feed?.seq ?? 0
  const ended = seq >= 390
  const enabled = isChartReplay(state) && (!state.feed || state.feed.streamId === replayId)
  const send = useEffectEvent(run)
  const session = useMemo(() => (enabled ? sampleMinutes().slice(390 * 7, 390 * 8) : []), [enabled])
  useEffect(() => {
    if (!enabled || !playing || ended) {
      return
    }
    const timer = setTimeout(() => {
      send({
        action: 'stream',
        streamId: replayId,
        seq: seq + 1,
        frames: [{ type: 'bar', bar: session[seq] }]
      })
    }, 1000)
    return () => clearTimeout(timer)
  }, [enabled, playing, ended, seq, session])
  if (state.sample && !isChartReplay(state)) {
    return (
      <Button
        size="toolbar"
        variant="ghost"
        onClick={() => model.openObject({ kind: 'chart', objectId: replayId })}
      >
        <Play />
        {t('investment.chart.replay', 'Replay')}
      </Button>
    )
  }
  if (!enabled) {
    return null
  }
  return (
    <>
      {!ended && (
        <Button size="toolbar" variant="outline" onClick={() => setPlaying(!playing)}>
          {playing ? <Pause /> : <Play />}
          {playing ? t('investment.chart.pause', 'Pause') : t('investment.chart.play', 'Play bars')}
        </Button>
      )}
      {seq > 0 && (!playing || ended) && (
        <Button
          size="toolbar"
          variant="ghost"
          onClick={() => run({ action: 'restart-replay' }, () => setPlaying(true))}
        >
          <RotateCcw />
          {t('investment.chart.restart', 'Restart replay')}
        </Button>
      )}
    </>
  )
}
