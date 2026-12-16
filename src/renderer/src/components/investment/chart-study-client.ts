import type { ChartView } from '../../../../shared/chart'
import { studyLag, studyLead, type StudyInstance } from '../../../../shared/chart-compute'
import { barChange, studyKey, type BarChange, type StudyValues } from './chart-viewport'
import type { StudyErrors, StudyReply, StudyRequest } from './chart-compute.worker'

type Frame = {
  data: ChartView
  studies: StudyInstance[]
  keys: Map<string, string>
}
const empty: StudyValues = {}
const noErrors: StudyErrors = {}

export class ChartStudyClient {
  private worker?: Worker
  private failed = false
  private ready?: Frame
  private active?: Frame
  private pending?: Frame
  private rows: StudyValues = empty
  private errors: StudyErrors = noErrors
  private suspended = new Map<string, string>()
  private watchdog?: ReturnType<typeof setTimeout>

  constructor(
    private readonly show: (rows: StudyValues, pending: boolean, errors: StudyErrors) => void,
    private readonly fail: () => void
  ) {}

  update(data: ChartView, change: BarChange, studies: StudyInstance[], pinned: boolean) {
    if (pinned || data.studyValues || data.studyErrors || !studies.length) {
      if (this.worker) {
        this.stop()
      }
      const frozen = data.studyValues ?? empty
      const errors = data.studyErrors ?? noErrors
      if (
        this.rows !== frozen ||
        this.errors !== errors ||
        change === 'reset' ||
        this.suspended.size
      ) {
        this.rows = frozen
        this.errors = errors
        this.suspended.clear()
        this.show(frozen, false, this.errors)
      }
      return
    }
    if (this.failed) {
      return
    }
    const keys = new Map(studies.map((s) => [s.id, studyKey(s)]))
    const previous = this.suspended.size
    for (const [id, key] of this.suspended) {
      if (keys.get(id) !== key) {
        this.suspended.delete(id)
      } else {
        keys.delete(id)
      }
    }
    if (!keys.size) {
      this.stop()
      this.rows = empty
      this.errors = noErrors
      this.display(empty, false, this.errors)
      return
    }
    const last = this.pending ?? this.active ?? this.ready
    if (
      change === 'same' &&
      previous === this.suspended.size &&
      last?.keys.size === keys.size &&
      Array.from(keys).every(([id, key]) => last.keys.get(id) === key)
    ) {
      return
    }
    this.schedule({ data, studies, keys })
  }

  private display(rows: StudyValues, pending: boolean, errors: StudyErrors) {
    // Keep checkpoint rows private until a corrected tail succeeds.
    if (Object.keys(errors).length) {
      rows = { ...rows }
      for (const id of Object.keys(errors)) {
        rows[id] = []
      }
    }
    if (!this.suspended.size) {
      this.show(rows, pending, errors)
      return
    }
    const diagnostics = { ...errors }
    for (const id of this.suspended.keys()) {
      diagnostics[id] = {
        code: 'WORKER_STOPPED',
        line: 1,
        col: 1,
        message: 'Chart Script stopped. Edit the script or its inputs to retry.'
      }
    }
    this.show(rows, pending, diagnostics)
  }

  private schedule(frame: Frame) {
    const { data, keys } = frame
    const studies = frame.studies.filter((s) => keys.has(s.id))
    const change = barChange(this.ready?.data, data)
    const previous = this.ready?.keys ?? new Map<string, string>()
    const added = studies.filter((s) => previous.get(s.id) !== keys.get(s.id))
    const removed = Array.from(previous.keys()).filter((id) => !keys.has(id))

    if (!this.active && change === 'same' && !added.length && !removed.length) {
      this.display(this.rows, false, this.errors)
      return
    }
    const available: StudyValues = {}
    const errors: StudyErrors = {}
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
        if (this.errors[study.id]) {
          errors[study.id] = this.errors[study.id]
        }
      }
    }
    this.display(available, true, errors)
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
      if (studies.some((study) => study.origin.kind === 'script')) {
        this.watchdog = setTimeout(() => this.error(), 12_000)
      }
      this.worker.postMessage(request)
    } catch {
      this.error()
    }
  }

  private receive({ replacements, patches, errors }: StudyReply) {
    clearTimeout(this.watchdog)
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
    this.errors = errors
    this.ready = this.active
    this.active = undefined
    if (this.pending) {
      const frame = this.pending
      this.pending = undefined
      this.schedule(frame)
    } else {
      this.display(next, false, errors)
    }
  }

  private error() {
    const active = this.active
    const desired = this.pending ?? active
    this.stop()
    if (active && desired) {
      const previous = this.suspended.size
      for (const study of active.studies) {
        const key = active.keys.get(study.id)
        if (key && study.origin.kind === 'script') {
          this.suspended.set(study.id, key)
        }
      }
      if (previous !== this.suspended.size) {
        this.update(desired.data, 'same', desired.studies, false)
        return
      }
    }
    this.failed = true
    this.display(empty, false, {})
    this.fail()
  }

  stop() {
    clearTimeout(this.watchdog)
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null
      this.worker.terminate()
      this.worker = undefined
    }
    this.active = this.pending = this.ready = undefined
  }
}
