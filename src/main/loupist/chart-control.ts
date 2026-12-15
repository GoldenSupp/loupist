import type { ChartRequest } from '../../shared/rpc-contract/chart-params'
import type { ChartResult } from '../../shared/chart'
import { requireThat } from './contract'
import { chartReceipt } from './chart-receipt'

type Handler = (request: ChartRequest) => Promise<ChartResult>
let current: Handler | undefined
export function registerChartControl(handler: Handler) {
  current = handler
  return () => {
    if (current === handler) {
      current = undefined
    }
  }
}
export async function runChartRequest(request: ChartRequest) {
  requireThat(
    current && request.command.action !== 'select',
    'Desktop chart service unavailable or unauthorized'
  )
  return chartReceipt(await current(request), request.command)
}
