import { useMemo } from 'react'
import { useStore } from 'zustand'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { plotStyle, visibleValuePlots, type StudyInstance } from '../../../../shared/chart-compute'
import type { ChartReadout } from './chart-studies'
import { plotColor } from './chart-viewport'
import { Badge } from '../ui/badge'

export function ChartStudyValues({
  study,
  store
}: {
  study: StudyInstance
  store: ChartReadout['store']
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const format = useMemo(
    () => new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 }),
    [locale]
  )
  const { index, rows, bars, errors } = useStore(store)
  const error = errors[study.id]
  if (error) {
    return (
      <Badge variant="compactOutline" className="text-destructive" title={error.message}>
        {t('investment.script.error', 'Error at {{line}}:{{col}}', {
          line: error.line,
          col: error.col
        })}
      </Badge>
    )
  }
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
        const color = plotColor(plot, style, row, bars?.[at], study.styles[plot.key]?.color)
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
