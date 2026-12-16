import { diffLines } from 'diff'

type Section = { heading: string; depth: number; text: string; owned: boolean }
const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

function split(body: string) {
  const parts: Section[] = []
  let part: Section = { heading: '', depth: 0, text: '', owned: false }
  let fence = ''
  for (const line of body.split(/(?<=\n)|(?<=\r)(?!\n)/)) {
    const raw = line.trimEnd()
    const ticks = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(raw)
    if (fence) {
      if (ticks && !ticks[2] && ticks[1].startsWith(fence)) {
        fence = ''
      }
    } else if (ticks && !(ticks[1][0] === '\x60' && ticks[2].includes('\x60'))) {
      fence = ticks[1]
    } else {
      const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/.exec(raw)
      if (atx) {
        if (part.text) {
          parts.push(part)
        }
        const heading = normalize((atx[2] ?? '').replace(/[ \t]+#+$/, ''))
        part = { heading, depth: atx[1].length, text: '', owned: heading === 'my notes' }
      }
    }
    if (/<!--\s*loupist:user-owned\s*-->/i.test(line)) {
      part.owned = true
    }
    part.text += line
  }
  if (part.text) {
    parts.push(part)
  }
  let lock = Infinity
  for (const p of parts) {
    if (p.depth <= lock && lock > 0) {
      lock = Infinity
    }
    if (p.depth > lock) {
      p.owned = true
    } else if (p.owned) {
      lock = p.depth
    }
  }
  return parts
}

export function omitUserSections(body: string): string {
  return split(body)
    .filter((s) => !s.owned)
    .map((s) => s.text)
    .join('')
}

export function restoreUserSections(body: string, publicBody: string): string {
  const parts = split(body)
  const next = split(publicBody)
  if (next.some((s) => s.owned)) {
    throw new Error('user_owned_section_protected')
  }
  const hidden = parts.filter((s) => s.owned)
  if (!hidden.length) {
    return publicBody
  }
  const chunks = new Map<number, string[]>()
  const result: string[] = []
  let last = 0
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].owned) {
      continue
    }
    const start = i
    while (parts[i + 1]?.owned) {
      i++
    }
    const following = parts[i + 1]
    const target = following
      ? next.findIndex((s, j) => j >= last && s.heading === following.heading)
      : next.length
    last = target < 0 ? next.length : target
    const pending = chunks.get(last) ?? []
    pending.push(
      parts
        .slice(start, i + 1)
        .map((p) => p.text)
        .join('')
    )
    chunks.set(last, pending)
  }
  for (let i = 0; i <= next.length; i++) {
    if (chunks.has(i)) {
      if (result.length && !result.at(-1)?.endsWith('\n')) {
        result.push('\n')
      }
      result.push(chunks.get(i)!.join(''))
    }
    if (next[i]) {
      result.push(next[i].text)
    }
  }
  const merged = result.join('')
  const protectedText = (sections: Section[]) =>
    sections
      .filter((s) => s.owned)
      .map((s) => s.text)
      .join('')
  if (protectedText(split(merged)) !== protectedText(parts)) {
    throw new Error('user_owned_section_protected')
  }
  return merged
}

type SectionPatch = { op: 'replace' | 'append' | 'remove'; heading: string; markdown?: string }
export function patchSections(body: string, operations: SectionPatch[]): string {
  for (const op of operations) {
    const sections = split(body)
    const heading = normalize(op.heading)
    const matches = sections.filter((s) => s.heading === heading)
    if (matches.length > 1 || (!matches.length && op.op !== 'append')) {
      throw new Error('section_not_unique')
    }
    let text = op.markdown ?? ''
    if (op.op !== 'remove' && !text.trim()) {
      throw new Error('missing_section_text')
    }
    const match = matches[0]
    if (!match) {
      body += `${body && !body.endsWith('\n') ? '\n' : ''}## ${op.heading}\n${text}`
      continue
    }
    if (match !== sections.at(-1) && text && !text.endsWith('\n')) {
      text += '\n'
    }
    if (op.op === 'append') {
      match.text += (match.text.endsWith('\n') ? '' : '\n') + text
    }
    if (op.op === 'replace') {
      match.text = (match.depth ? `${match.text.split('\n')[0]}\n` : '') + text
    }
    if (op.op === 'remove') {
      match.text = ''
    }
    body = sections.map((s) => s.text).join('')
  }
  return body
}

type Edit = { start: number; end: number; text: string }
function edits(before: string, after: string) {
  const changes = diffLines(before, after, { maxEditLength: 4096 })
  if (!changes) {
    return
  }
  const result: Edit[] = []
  let cursor = 0
  for (const change of changes) {
    if (!change.added && !change.removed) {
      cursor += change.value.length
      continue
    }
    let edit = result.at(-1)
    if (!edit || edit.end !== cursor) {
      edit = { start: cursor, end: cursor, text: '' }
      result.push(edit)
    }
    if (change.removed) {
      cursor += change.value.length
      edit.end = cursor
    } else {
      edit.text += change.value
    }
  }
  return result
}

export function mergeText(base: string, head: string, incoming: string): string | undefined {
  if (base === head || head === incoming) {
    return incoming
  }
  if (base === incoming) {
    return head
  }
  const ours = edits(base, head)
  const theirs = edits(base, incoming)
  if (!ours || !theirs) {
    return
  }
  const changes = [...ours, ...theirs].sort((a, b) => a.start - b.start || a.end - b.end)
  let pos = 0
  let previous: Edit | undefined
  let text = ''
  for (const edit of changes) {
    if (
      previous?.start === edit.start &&
      previous.end === edit.end &&
      previous.text === edit.text
    ) {
      continue
    }
    if (edit.start < pos || (previous?.start === edit.start && previous.end === edit.end)) {
      return
    }
    text += base.slice(pos, edit.start) + edit.text
    pos = edit.end
    previous = edit
  }
  return text + base.slice(pos)
}

export function changesHumanText(
  history: { body: string; updatedBy: string }[],
  proposed: string
): boolean {
  const protectedLines = new Set<string>()
  const suppressed = new Set<string>()
  let previous = ''
  const lines = (s: string) => s.split('\n').map(normalize).filter(Boolean)
  for (const page of history) {
    const current = omitUserSections(page.body)
    if (page.updatedBy !== 'agent') {
      const edits = diffLines(previous, current, { maxEditLength: 4096, ignoreNewlineAtEof: true })
      if (!edits) {
        return true
      }
      for (const change of edits) {
        if (change.removed || change.added) {
          for (const line of lines(change.value)) {
            if (change.removed) {
              suppressed.add(line)
            } else {
              suppressed.delete(line)
              protectedLines.add(line)
            }
          }
        }
      }
    }
    previous = current
  }
  const changes = diffLines(previous, proposed, { maxEditLength: 4096, ignoreNewlineAtEof: true })
  if (!changes) {
    return true
  }
  return changes.some(
    (change) =>
      (change.removed || change.added) &&
      lines(change.value).some((line) => (change.removed ? protectedLines : suppressed).has(line))
  )
}
