import { useTranslate } from '@/i18n/use-translate'
import { useEffect, useState, useEffectEvent, useMemo } from 'react'
import { Pause, Play } from 'lucide-react'
import { replayId, replaySource, sampleMinutes } from '../../../../shared/chart-sample'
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
  run: (c: ChartCommand) => void
}) {
  const t = useTranslate()
  const [playing, setPlaying] = useState(false)
  const seq = state.feed?.seq ?? 0
  const ended = seq >= 390
  const enabled =
    state.source === replaySource &&
    state.objectRef.id === replayId &&
    (!state.feed || state.feed.streamId === replayId)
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
  if (state.sample) {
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
    <Button size="toolbar" variant="outline" disabled={ended} onClick={() => setPlaying(!playing)}>
      {playing && !ended ? <Pause /> : <Play />}
      {ended
        ? t('investment.chart.complete', 'Complete')
        : playing
          ? t('investment.chart.pause', 'Pause')
          : t('investment.chart.play', 'Play bars')}
    </Button>
  )
}
