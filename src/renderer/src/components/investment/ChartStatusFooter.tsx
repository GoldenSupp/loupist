import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { ChartView } from '../../../../shared/chart'
import type { Tool } from './ChartCanvas'

export function chartStatusLabel(t: Translate, rawStatus: string): string {
  switch (rawStatus) {
    case 'Snapshot':
      return t('investment.chart.status.snapshot', 'Snapshot')
    case 'Sample':
      return t('investment.chart.status.sample', 'Sample')
    case 'Live':
      return t('investment.chart.status.live', 'Live')
    case 'Stale':
      return t('investment.chart.status.stale', 'Delayed')
    case 'Reconnecting':
      return t('investment.chart.status.reconnecting', 'Reconnecting')
    case 'Offline':
      return t('investment.chart.status.offline', 'Offline')
    default:
      return rawStatus
  }
}

export function ChartStatusFooter({
  tool,
  snapshot,
  barsCount,
  events,
  drawings,
  agents,
  revision
}: {
  tool: Tool
  snapshot: boolean
  barsCount: number
  events: ChartView['events']
  drawings: ChartView['drawings']
  agents: boolean
  revision: number
}) {
  const t = useTranslate()

  return (
    <div className="flex items-center justify-between gap-2 border-t px-3 py-1 text-2xs text-muted-foreground">
      <span className="truncate">
        {tool !== 'pan'
          ? tool === 'select'
            ? t('investment.chart.selectHint', 'Drag across bars or use Shift + arrows')
            : tool === 'trend' || tool === 'zone'
              ? t('investment.chart.twoPrices', 'Drag between two prices')
              : t('investment.chart.place', 'Click to place')
          : snapshot
            ? t('investment.chart.version', '{{total}} bars · v{{version}}', {
                total: barsCount,
                version: revision
              })
            : [...events, ...drawings.flatMap((d) => (agents && d.event ? [d.event] : []))]
                .map((e) => (e.eventDate ? `${e.text} (${e.eventDate})` : e.text))
                .join(' · ') || t('investment.chart.bars', '{{total}} bars', { total: barsCount })}
      </span>
      <span className="shrink-0">{t('investment.chart.credit', 'KLineChart')}</span>
    </div>
  )
}
