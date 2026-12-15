import { TaKernel } from '../../../../shared/chart-compute/ta-kernel'
import type { StudyInstance, PlotRow } from '../../../../shared/chart-compute/model'
import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'

export type StudyRequest = {
  reset: boolean
  bars: ChartBar[]
  added: StudyInstance[]
  removed: string[]
}
export type StudyReply = {
  replacements: Record<string, PlotRow[]>
  patches: Record<string, { index: number; row: PlotRow }[]>
}

let bars: ChartBar[] = []
const kernels = new Map<string, TaKernel>()

self.onmessage = ({ data }: MessageEvent<StudyRequest>) => {
  const { added, removed, reset } = data
  for (const id of removed) {
    kernels.delete(id)
  }
  for (const study of added) {
    kernels.delete(study.id)
  }
  const result: StudyReply = { replacements: {}, patches: {} }
  if (reset) {
    bars = data.bars
    for (const [id, kernel] of kernels) {
      result.replacements[id] = kernel.reset(bars)
    }
  } else if (data.bars.length) {
    for (const bar of data.bars) {
      if (bars.at(-1)?.timestamp === bar.timestamp) {
        bars[bars.length - 1] = bar
      } else {
        bars.push(bar)
      }
    }
    for (const [id, kernel] of kernels) {
      result.patches[id] = data.bars.flatMap((bar) => kernel.update(bar))
    }
  }
  for (const study of added) {
    const kernel = new TaKernel(study, { projectForward: true })
    kernels.set(study.id, kernel)
    result.replacements[study.id] = kernel.reset(bars)
  }
  self.postMessage(result)
}
