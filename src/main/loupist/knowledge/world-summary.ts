import { editSchema } from '../world/validation'
import { sourceRevision } from '../world/proposal'

export function worldSummary(raw: string, id: string) {
  try {
    const body: unknown = JSON.parse(raw)
    if (
      !body ||
      typeof body !== 'object' ||
      'op' in body ||
      'reviewed' in body ||
      'requestId' in body
    ) {
      return
    }
    const result = editSchema.safeParse({
      ...body,
      op: 'save',
      requestId: id,
      reviewed: true,
      available: true
    })
    if (!result.success || result.data.op !== 'save') {
      return
    }
    const { from, relation, to, title, source, start, end, previousRevisionId } = result.data
    return {
      from,
      relation,
      to,
      title,
      ...(result.data.url && { url: result.data.url }),
      excerpt: source.slice(start, end),
      revision: previousRevisionId ?? sourceRevision(result.data),
      raw
    }
  } catch {
    return undefined
  }
}
