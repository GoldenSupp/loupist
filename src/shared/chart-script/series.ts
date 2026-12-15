import { studySpec } from '../chart-compute/catalog'
import type { BuiltinStudyType, StudyInstance } from '../chart-compute/model'
import type { Calculate } from '../chart-compute/rolling'
import { compileStudy } from '../chart-compute/ta-kernel'
import type { Series } from '../chart-compute/window'
import type { Position } from './diagnostic'
import { finite, spend, type Cell, type Frame, type Graph, type ValueType } from './graph'

// Each rolling slot accounts for its suffix, sample and aggregation storage.
const slotBytes = 512

export function seriesOperations(graph: Graph, at: Position, a: Cell) {
  function single(make: () => (f: Frame) => number, slots = 0, type: ValueType = 'number') {
    graph.reserve(at, slots * slotBytes)
    const cell = graph.series(type)
    let step: ((f: Frame) => number) | undefined
    graph.emit(
      at,
      (frame) => {
        step ??= make()
        cell.value = finite(step(frame))
      },
      6
    )
    return [cell]
  }
  function window(make: () => Series, n: number, source = a, type: ValueType = 'number') {
    return single(
      () => {
        const step = make()
        return ({ commit }) => step(source.value, commit)
      },
      n,
      type
    )
  }
  function builtin(
    type: BuiltinStudyType,
    params: StudyInstance['params'],
    fields: string[],
    slots = 0,
    source?: Cell
  ) {
    const bytes = slots * slotBytes
    graph.reserve(at, bytes)
    const spec = studySpec(type)
    const instance: StudyInstance = {
      id: 'series',
      origin: { kind: 'builtin', version: 1, type },
      paneId: '',
      author: 'user',
      adoptedByUser: true,
      styles: {},
      visible: true,
      params: { ...Object.fromEntries(spec.inputs.map((def) => [def.key, def.default])), ...params }
    }
    const outputs = fields.map(() => graph.series())
    let step: Calculate | undefined
    let seeded = false
    graph.emit(
      at,
      (frame) => {
        const { sample, commit } = frame
        const price = source?.value ?? sample.close
        if (
          !Number.isFinite(price) ||
          (spec.volume && !Number.isFinite(sample.volume)) ||
          (spec.candles &&
            (!Number.isFinite(sample.high) ||
              !Number.isFinite(sample.low) ||
              !Number.isFinite(sample.open)))
        ) {
          if (commit) {
            step = undefined
            seeded = false
          }
          for (const output of outputs) {
            output.value = Number.NaN
          }
          return
        }
        if (!seeded) {
          spend(frame, at, slots)
          seeded = commit
        }
        step ??= compileStudy(instance)
        const row = step(source ? { ...sample, source: price } : sample, commit)
        if (type === 'SUPERTREND') {
          outputs[0].value = finite(row.up ?? row.down)
          outputs[1].value = Number.isFinite(row.up)
            ? -1
            : Number.isFinite(row.down)
              ? 1
              : Number.NaN
        } else {
          for (let i = 0; i < outputs.length; i++) {
            outputs[i].value = finite(row[fields[i]])
          }
        }
      },
      type === 'CCI' ? 48 : 12
    )
    return outputs
  }

  return { single, window, builtin }
}
