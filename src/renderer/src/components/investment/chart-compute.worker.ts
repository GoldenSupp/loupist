import { TaKernel } from '../../../../shared/chart-compute/ta-kernel'
import type { StudyInstance, PlotRow } from '../../../../shared/chart-compute/model'
import { createScriptKernel, scriptDiagnostic } from '../../../../shared/chart-script'
import type { ScriptDiagnostic } from '../../../../shared/chart-script/contracts'
import type { ChartBar } from '../../../../shared/rpc-contract/chart-params'

export type StudyRequest = {
  reset: boolean
  bars: ChartBar[]
  added: StudyInstance[]
  removed: string[]
}
export type StudyErrors = Record<string, ScriptDiagnostic>
export type StudyReply = {
  replacements: Record<string, PlotRow[]>
  patches: Record<string, { index: number; row: PlotRow }[]>
  errors: StudyErrors
}

type Job = {
  study: StudyInstance
  kernel?: Pick<TaKernel, 'reset' | 'update' | 'rows'> & { readonly retryTimestamp?: number }
  error?: ScriptDiagnostic
}

let bars: ChartBar[] = []
const jobs = new Map<string, Job>()

function createKernel(study: StudyInstance) {
  if (study.origin.kind === 'builtin') {
    return new TaKernel(study, { projectForward: true })
  }
  if (!study.origin.source) {
    throw new Error('Study Script source is unavailable.')
  }
  return createScriptKernel(study.origin.source, study.params)
}

self.onmessage = ({ data }: MessageEvent<StudyRequest>) => {
  for (const id of data.removed) {
    jobs.delete(id)
  }
  for (const study of data.added) {
    jobs.set(study.id, { study })
  }
  if (data.reset) {
    bars = data.bars
  } else {
    for (const bar of data.bars) {
      if (bars.at(-1)?.timestamp === bar.timestamp) {
        bars[bars.length - 1] = bar
      } else {
        bars.push(bar)
      }
    }
  }
  const result: StudyReply = { replacements: {}, patches: {}, errors: {} }
  for (const [id, job] of jobs) {
    // Only the provisional row can recover without a full history reset.
    if (
      job.error &&
      !data.reset &&
      (!data.bars.length || job.kernel?.retryTimestamp !== data.bars[0].timestamp)
    ) {
      result.errors[id] = job.error
      continue
    }
    try {
      if (data.reset || !job.kernel) {
        job.kernel ??= createKernel(job.study)
        result.replacements[id] = job.kernel.reset(bars)
      } else if (data.bars.length) {
        result.patches[id] = []
        for (const bar of data.bars) {
          result.patches[id].push(...job.kernel.update(bar))
        }
      }
      job.error = undefined
    } catch (error) {
      if (job.study.origin.kind !== 'script') {
        throw error
      }
      const diagnostic = scriptDiagnostic(error)
      job.error = diagnostic
      result.errors[id] = diagnostic
      if (
        job.kernel?.retryTimestamp === undefined ||
        job.kernel.retryTimestamp !== bars.at(-1)?.timestamp
      ) {
        job.kernel = undefined
        delete result.patches[id]
        result.replacements[id] = []
      } else if (!result.patches[id]) {
        result.replacements[id] = job.kernel.rows
      }
    }
  }
  self.postMessage(result)
}
