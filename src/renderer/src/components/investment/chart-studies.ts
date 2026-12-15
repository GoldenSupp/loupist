import { useLayoutEffect, useState } from 'react'
import { createStore } from 'zustand/vanilla'
import type { Translate } from '@/i18n/use-translate'
import type { ChartCoverage, ChartView } from '../../../../shared/chart'
import {
  createStudy,
  plotStyle,
  studySpec,
  supportsStudy,
  type IndicatorSpec,
  type StudyInstance,
  type StudyPatch
} from '../../../../shared/chart-compute'
import type { StudyValues } from './chart-viewport'
import type { useChart } from './use-chart'

export type RunChart = ReturnType<typeof useChart>['run']

type Readout = {
  bars?: ChartView['bars']
  index: number
  timestamp?: number
  rows: StudyValues
}

// Crosshair updates only notify the value labels, not the chart or its toolbar.
export function useChartReadout(data?: ChartView) {
  const [store] = useState(() => createStore<Readout>(() => ({ index: -1, rows: {} })))
  const bars = data?.bars
  useLayoutEffect(() => {
    const { index, timestamp } = store.getState()
    if (timestamp === undefined || bars?.[index]?.timestamp === timestamp) {
      store.setState({ bars })
      return
    }
    // A rolling feed can drop the first bar while the data window holds its last hover.
    const next =
      bars?.[index - 1]?.timestamp === timestamp
        ? index - 1
        : (bars?.findIndex((bar) => bar.timestamp === timestamp) ?? -1)
    store.setState({ bars, index: next, timestamp: bars?.[next]?.timestamp })
  }, [bars, store])
  return {
    store,
    hover: (index: number) => {
      const timestamp = bars?.[index]?.timestamp
      if (timestamp !== store.getState().timestamp) {
        store.setState({ index: timestamp === undefined ? -1 : index, timestamp })
      }
    },
    receive: (rows: StudyValues) => store.setState({ rows })
  }
}
export type ChartReadout = ReturnType<typeof useChartReadout>

export function studyName(t: Translate, spec: IndicatorSpec) {
  return t(`investment.study.names.${spec.type}`, spec.name)
}

export function fieldLabel(t: Translate, label: string) {
  return t(`investment.study.fields.${label.replaceAll(/[^a-zA-Z0-9]/g, '')}`, label)
}

export function studySummary(study: StudyInstance) {
  const { params, origin, label } = study
  const values = studySpec(origin.type)
    .inputs.filter((def) =>
      def.type === 'int' || def.type === 'float'
        ? params[def.key] !== 0
        : def.type === 'source' && params.source !== 'close'
    )
    .map(({ key }) => params[key])
  if (params.seed === 'SMA') {
    values.push('SMA')
  }
  if (params.doubleHistogram === true) {
    values.push('×2')
  }
  return [label, origin.type.replaceAll('_', ' '), values.join(' · ')].filter(Boolean).join('  ')
}

export function studyUnavailable(t: Translate, study: StudyInstance, coverage: ChartCoverage) {
  if (supportsStudy(study, coverage)) {
    return undefined
  }
  return !coverage.volume &&
    (studySpec(study.origin.type).volume || study.params.source === 'volume')
    ? t('investment.study.needsVolume', 'Needs volume on every bar')
    : t('investment.study.needsCandles', 'Needs open, high and low on every bar')
}

export { hasVisiblePlots, studyVisible } from '../../../../shared/chart-compute'

export function studySettings({
  label,
  params,
  styles,
  visible,
  timeframes
}: StudyInstance): StudyPatch {
  return { label: label ?? '', params, styles, visible, timeframes: timeframes ?? [] }
}

export function defaultSettings(study: StudyInstance): StudyPatch {
  const { type } = study.origin
  const defaults = createStudy(type, study.id, study.author)
  return {
    ...studySettings(defaults),
    styles: Object.fromEntries(
      studySpec(type).plots.map((plot) => [plot.key, plotStyle(defaults, plot)])
    )
  }
}
