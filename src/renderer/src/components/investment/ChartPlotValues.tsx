import { useMemo } from 'react'
import { useStore } from 'zustand'
import { useIntlLocale } from '@/i18n/use-translate'
import { plotStyle, visibleValuePlots, type StudyInstance } from '../../../../shared/chart-compute'
import type { ChartReadout } from './chart-studies'
import { plotColor } from './chart-viewport'
export function PlotValues({
  study,
  store
}: {
  study: StudyInstance
  store: ChartReadout['store']
}) {
  const locale = useIntlLocale()
  const format = useMemo(
    () => new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 }),
    [locale]
  )
  const { index, rows, bars } = useStore(store)
  const at = bars?.[index] ? index : (bars?.length ?? 0) - 1
  const row = rows[study.id]?.[at]
  if (!row) {
    return <span className="text-muted-foreground">…</span>
  }
  return (
    <span className="flex min-w-0 gap-2 overflow-hidden font-mono tabular-nums">
      {visibleValuePlots(study).map((plot) => {
        const style = plotStyle(study, plot)
        const value = row[plot.key]
        const color = plotColor(plot, style, row, bars?.[at])
        return (
          <span
            key={plot.key}
            className="shrink-0"
            style={{ color: `color-mix(in srgb, ${color} 76%, var(--foreground))` }}
          >
            {value == null ? '—' : format.format(value)}
          </span>
        )
      })}
    </span>
  )
}
