import type { ChartResult, ChartView } from '../../shared/chart'
import type { ChartCommand } from '../../shared/rpc-contract/chart-params'

export function chartReceipt({ objects, state }: ChartResult, command: ChartCommand) {
  if (!state) {
    return { objects }
  }
  const cited =
    (command.action === 'read-selection' || command.action === 'open') && command.revision
  const {
    objectRef,
    cursor,
    revision,
    source,
    tf,
    resolution,
    feed,
    studies,
    drawings,
    selection,
    bars
  } =
    cited && state.selection
      ? { ...state.selection, selection: state.selection, feed: undefined }
      : state
  const summary: Omit<ChartView, 'bars' | 'events' | 'drawings'> = {
    objectRef,
    cursor,
    revision,
    source,
    tf,
    resolution,
    studies
  }
  return {
    ...summary,
    feed,
    count: bars.length,
    last: bars.at(-1),
    selectionId: selection?.id,
    ...(command.action === 'read-selection'
      ? { selection, drawings, events: cited ? selection?.events : state.events }
      : {})
  }
}
