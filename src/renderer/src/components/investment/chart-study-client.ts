import type { ChartView } from '../../../../shared/chart'
import { studyLag, studyLead, type StudyInstance } from '../../../../shared/chart-compute'
import { barChange, type BarChange, type StudyValues } from './chart-viewport'
import type { StudyReply, StudyRequest } from './chart-compute.worker'

type Frame = {
  data: ChartView
  studies: StudyInstance[]
  keys: Map<string, string>
}
const empty: StudyValues = {}

export class ChartStudyClient {
  private worker?: Worker
  private failed = false
  private ready?: Frame
  private active?: Frame
  private pending?: Frame
  private rows: StudyValues = empty

  constructor(
    private readonly show: (rows: StudyValues, pending?: boolean) => void,
    private readonly fail: () => void
  ) {}

  update(data: ChartView, change: BarChange, studies: StudyInstance[], pinned: boolean) {
    if (pinned || !studies.length) {
      if (this.worker) {
        this.stop()
      }
      const frozen = pinned && data.studyValues ? data.studyValues : empty
      if (this.rows !== frozen || change === 'reset') {
        this.rows = frozen
        this.show(frozen)
      }
      return
    }
    if (this.failed) {
      return
    }
    const keys = new Map(studies.map((s) => [s.id, JSON.stringify([s.origin, s.params])]))
    const last = this.pending ?? this.active ?? this.ready
    if (
      change === 'same' &&
      last?.keys.size === keys.size &&
      studies.every((s) => last.keys.get(s.id) === keys.get(s.id))
    ) {
      return
    }
    this.schedule({ data, studies, keys })
  }

  private schedule(frame: Frame) {
    const { data, studies, keys } = frame
    const change = barChange(this.ready?.data, data)
    const previous = this.ready?.keys ?? new Map<string, string>()
    const added = studies.filter((s) => previous.get(s.id) !== keys.get(s.id))
    const removed = Array.from(previous.keys()).filter((id) => !keys.has(id))

    if (!this.active && change === 'same' && !added.length && !removed.length) {
      this.show(this.rows)
      return
    }
    const available: StudyValues = {}
    if (change !== 'reset') {
      for (const study of studies) {
        if (previous.get(study.id) !== keys.get(study.id)) {
          continue
        }
        const rows = this.rows[study.id]
        if (typeof change === 'number') {
          const end = change + studyLead(study)
          if (rows.length > end) {
            rows.length = end
          }
          for (let i = change; i < Math.min(rows.length, data.bars.length); i++) {
            rows[i] = undefined
          }
          const lag = studyLag(study)
          // The incoming close may also replace an earlier, displaced sample.
          for (
            let i = Math.max(0, change - lag);
            i < Math.min(rows.length, data.bars.length - lag);
            i++
          ) {
            rows[i] = undefined
          }
        }
        available[study.id] = rows
      }
    }
    this.show(available, true)
    // Keep only one in-flight request and the newest desired view during bursts.
    if (this.active) {
      this.pending = frame
      return
    }
    this.active = frame
    const request: StudyRequest = {
      reset: change === 'reset',
      bars:
        change === 'reset' ? data.bars : typeof change === 'number' ? data.bars.slice(change) : [],
      added,
      removed
    }
    try {
      if (!this.worker) {
        this.worker = new Worker(new URL('./chart-compute.worker.ts', import.meta.url), {
          type: 'module'
        })
        this.worker.onmessage = ({ data }: MessageEvent<StudyReply>) => this.receive(data)
        this.worker.onerror = this.worker.onmessageerror = () => this.error()
      }
      this.worker.postMessage(request)
    } catch {
      this.error()
    }
  }

  private receive({ replacements, patches }: StudyReply) {
    if (!this.active) {
      return
    }
    const next: StudyValues = {}
    for (const id of this.active.keys.keys()) {
      const rows = replacements[id] ?? this.rows[id]
      for (const { index, row } of patches[id] ?? []) {
        rows[index] = row
      }
      next[id] = rows
    }
    this.rows = next
    this.ready = this.active
    this.active = undefined
    if (this.pending) {
      const frame = this.pending
      this.pending = undefined
      this.schedule(frame)
    } else {
      this.show(next)
    }
  }

  private error() {
    this.stop()
    this.failed = true
    this.show(empty)
    this.fail()
  }

  stop() {
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null
      this.worker.terminate()
      this.worker = undefined
    }
    this.active = this.pending = this.ready = undefined
  }
}
