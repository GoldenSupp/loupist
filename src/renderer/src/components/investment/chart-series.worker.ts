import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'
import { heikinAshi } from './chart-series'

export type SeriesRequest = { bars: ChartBar[]; previous?: ChartBar }
self.onmessage = ({ data }: MessageEvent<SeriesRequest>) => {
  self.postMessage(heikinAshi(data.bars, data.previous))
}
