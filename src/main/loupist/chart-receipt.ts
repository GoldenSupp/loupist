import { chartLink } from '../../shared/loupist/object-link'
import { chartCoverage, supportsStudy, type ChartResult } from '../../shared/chart'
import { isChartReplay } from '../../shared/chart-sample'
import type { ChartCommand } from '../../shared/rpc-contract/chart-params'

export function chartReceipt({ objects, state }: ChartResult, command: ChartCommand) {
  if (!state) {
    return { objects }
  }
  const cited =
    (command.action === 'read-selection' || command.action === 'open') && command.revision
  const view = cited && state.selection ? state.selection : state
  const { objectRef, cursor, revision, source, tf, resolution, studies, bars } = view
  const coverage = chartCoverage(bars)
  return {
    objectRef,
    link: chartLink(objectRef.id, cited || undefined),
    selectionLink: state.selection && chartLink(objectRef.id, state.selection.id),
    cursor,
    revision,
    source,
    tf,
    resolution,
    studies,
    visibleStudies: bars.length ? studies.filter((study) => supportsStudy(study, coverage)) : [],
    sample: view.sample || isChartReplay(view),
    coverage,
    feed: cited ? undefined : state.feed,
    count: bars.length,
    last: bars.at(-1),
    selectionId: state.selection?.id,
    ...(command.action === 'read-selection'
      ? {
          selection: state.selection,
          drawings: view.drawings,
          events: view.events,
          eventsScope: cited ? 'selection' : 'chart'
        }
      : {})
  }
}
