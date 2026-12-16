import { Clock3, Radio, Camera } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useNowSnapshot } from '@/lib/window-activity/use-now'
import { chartStatusLabel } from './ChartStatusFooter'
import { feedStatus, type Feed, type ChartMode } from '../../../../shared/chart'
import { Badge } from '../ui/badge'

export function chartModeLabel(t: Translate, mode: ChartMode) {
  switch (mode) {
    case 'live':
      return t('investment.chart.status.live', 'Live')
    case 'batch':
      return t('investment.chart.status.batch', 'Batch')
    case 'fixed':
      return t('investment.chart.status.fixed', 'Fixed')
  }
}

export function ChartModeTag({
  mode,
  feed,
  compact = false
}: {
  mode: ChartMode
  feed?: Feed
  compact?: boolean
}) {
  const t = useTranslate()
  const status = useNowSnapshot(
    1000,
    (now) => feedStatus(feed, now),
    mode === 'live' && !!feed && !feed.reconnecting
  )
  const detail = mode === 'live' && status !== 'Live' ? chartStatusLabel(t, status) : undefined
  const Icon = { live: Radio, batch: Clock3, fixed: Camera }[mode]
  return (
    <Badge
      data-chart-mode={mode}
      variant={
        mode === 'live'
          ? detail
            ? 'warning'
            : 'success'
          : mode === 'fixed'
            ? 'compactMuted'
            : 'compactOutline'
      }
      className={cn(
        'text-2xs',
        compact && 'px-1.5 py-0',
        compact &&
          mode !== 'live' &&
          'border-worktree-sidebar-foreground/20 text-worktree-sidebar-foreground/80'
      )}
    >
      {!compact && <Icon />}
      {chartModeLabel(t, mode)}
      {detail && <span className={compact ? 'sr-only' : 'hidden @sm:inline'}>· {detail}</span>}
    </Badge>
  )
}
