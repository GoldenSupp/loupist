import { randomUUID } from 'node:crypto'
import type { ImportPreview, StructuredInput } from '../../../shared/loupist/import'
import { requireThat } from '../contract'
import { evidence, type replay } from './history'
import { editSchema } from './validation'

export function reviewedChanges(
  input: StructuredInput,
  preview: ImportPreview,
  author: string,
  destination: string,
  history: ReturnType<typeof replay>
) {
  const bytes = Buffer.from(input.raw)
  return preview.batch.figures.map((f) => {
    const { measurement: m } = f.observation
    const source = bytes.subarray(f.start, f.end).toString()
    const edit = editSchema.parse({
      op: 'save',
      requestId: randomUUID(),
      reviewed: true,
      available: true,
      source,
      start: 0,
      end: source.length,
      title: f.title,
      from: f.subject.symbol ?? f.subject.name,
      relation: m.metric,
      to: f.amount
    })
    requireThat(edit.op === 'save', 'invalid')
    history.check(edit)
    return {
      author,
      recordedAt: new Date().toISOString(),
      edit,
      object: evidence(destination, edit).object
    }
  })
}
