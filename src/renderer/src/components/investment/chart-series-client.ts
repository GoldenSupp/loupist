import type { ChartView } from '../../../../shared/chart'
import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'
import type { SeriesRequest } from './chart-series.worker'
import { barChange } from './chart-viewport'

type Frame = { data: ChartView; show: (bars: ChartBar[]) => void }

export class ChartSeriesClient {
  private worker?: Worker
  private ready?: ChartView
  private bars: ChartBar[] = []
  private active = false
  private latest?: Frame

  constructor(private readonly fail: () => void) {}

  update(data: ChartView, show: Frame['show']) {
    this.latest = { data, show }
    if (this.active) {
      return
    }
    const change = barChange(this.ready, data)
    if (change === 'same') {
      show(this.bars)
      return
    }
    this.active = true
    const from = change === 'reset' ? 0 : change
    const request: SeriesRequest = { bars: data.bars.slice(from), previous: this.bars[from - 1] }
    try {
      this.worker ??= new Worker(new URL('./chart-series.worker.ts', import.meta.url), {
        type: 'module'
      })
      this.worker.onmessage = ({ data: rows }: MessageEvent<ChartBar[]>) => {
        if (!this.latest) {
          return
        }
        this.bars = this.bars.slice(0, from).concat(rows)
        this.ready = data
        this.active = false
        const latest = this.latest
        const next = latest.data
        // A continuous feed can outrun the worker. Paint completed frames from the same chart.
        if (
          data.revision !== next.revision &&
          data.objectRef.id === next.objectRef.id &&
          data.tf === next.tf &&
          data.resolution === next.resolution &&
          data.source === next.source &&
          data.layoutRevision === next.layoutRevision
        ) {
          show(this.bars)
        }
        this.update(next, latest.show)
      }
      this.worker.onerror = this.worker.onmessageerror = () => this.error()
      this.worker.postMessage(request)
    } catch {
      this.error()
    }
  }

  private error() {
    this.stop()
    this.fail()
  }

  stop() {
    if (this.worker) {
      this.worker.onmessage = this.worker.onmessageerror = this.worker.onerror = null
      this.worker.terminate()
      this.worker = undefined
      this.bars = []
    }
    this.active = false
    this.latest = this.ready = undefined
  }
}
