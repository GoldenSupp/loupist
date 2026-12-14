import { useTranslate } from '@/i18n/use-translate'
import type { ChartView } from '../../../../shared/chart'
import { Button } from '../ui/button'
import { time } from './ChartCitation'
const fields = ['open', 'high', 'low', 'close', 'volume'] as const

export function ChartTable({
  data,
  choose
}: {
  data: ChartView
  choose: (index: number, extend: boolean) => void
}) {
  const t = useTranslate()
  const headings = {
    open: t('investment.chart.colOpen', 'Open'),
    high: t('investment.chart.colHigh', 'High'),
    low: t('investment.chart.colLow', 'Low'),
    close: t('investment.chart.colClose', 'Close'),
    volume: t('investment.chart.colVolume', 'Volume')
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto scrollbar-sleek">
      <table className="w-full text-right font-mono text-xs tabular-nums">
        <thead className="sticky top-0 bg-muted">
          <tr>
            <th className="p-2 text-left">{t('investment.chart.utc', 'UTC')}</th>
            {fields.map((key) => (
              <th key={key} className="p-2 capitalize">
                {headings[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.bars.map((row, index) => (
            <tr key={row.timestamp} className="border-b hover:bg-accent">
              <td className="text-left">
                <Button size="toolbar" variant="ghost" onClick={(e) => choose(index, e.shiftKey)}>
                  {time(row.timestamp)}
                </Button>
              </td>
              {fields.map((key) => (
                <td key={key} className="px-2">
                  {row[key] ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Legend({ data, index }: { data: ChartView; index: number }) {
  const t = useTranslate()
  const i = data.bars[index] ? index : data.bars.length - 1
  const bar = data.bars[i]
  if (!bar) {
    return null
  }
  const base = data.bars[i - 1]?.close ?? bar.open
  const delta = base == null ? undefined : bar.close - base
  const color = !delta ? 'text-foreground' : delta > 0 ? 'text-status-success' : 'text-destructive'
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 font-mono text-2xs tabular-nums">
      <span className="text-muted-foreground">
        {time(bar.timestamp)} {t('investment.chart.utc', 'UTC')}
      </span>
      {fields.map((key) => (
        <span key={key} className={key === 'volume' ? 'text-foreground' : color}>
          <span className="text-muted-foreground">{key[0].toUpperCase()} </span>
          {bar[key]?.toLocaleString('en-US', {
            maximumFractionDigits: 8,
            minimumFractionDigits: key === 'volume' ? 0 : 2
          }) ?? '—'}
        </span>
      ))}
      {delta != null && (
        <span className={color}>
          {delta > 0 ? '+' : ''}
          {delta.toFixed(2)} {base ? `(${((delta / base) * 100).toFixed(2)}%)` : ''}
        </span>
      )}
    </div>
  )
}
