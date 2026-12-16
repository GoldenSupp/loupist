import { createHash } from 'node:crypto'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { BoundedMap } from '../../../shared/collections/bounded-map'
import type { LensRequest } from '../../../shared/loupist/lens-request'

const pending = new BoundedMap<string, string>({ maxEntries: 2000 })

function fingerprint(action: 'rules.set' | 'rules.toggle' | 'method', value: string | boolean) {
  return createHash('sha256')
    .update(JSON.stringify([action, value]))
    .digest('hex')
}

export function clearLensInstruction(sessionId?: string) {
  if (sessionId === undefined) {
    pending.clear()
  } else {
    pending.delete(sessionId)
  }
}

export function rememberLensInstruction(sessionId: string, message: AgentJournalMessageItem) {
  pending.delete(sessionId)
  const [block] = message.blocks
  // Only a plain message stamped by the local desktop can authorize a change.
  if (
    message.role !== 'user' ||
    message.typedBy?.by !== 'host' ||
    Object.keys(message).some((key) => !['kind', 'role', 'blocks', 'typedBy'].includes(key)) ||
    message.blocks.length !== 1 ||
    block.type !== 'text' ||
    Object.keys(block).some((key) => key !== 'type' && key !== 'text') ||
    !block.text.isWellFormed() ||
    block.text.length > 16512 ||
    /<<<(?:END_)?UNTRUSTED_EVIDENCE>>>/i.test(block.text)
  ) {
    return
  }
  const toggle = /^(?:My Rules|내 규칙|나의 규칙) (on|off|켜기|끄기)$/i.exec(block.text)
  if (toggle) {
    pending.set(sessionId, fingerprint('rules.toggle', /^(on|켜기)$/i.test(toggle[1])))
    return
  }
  const command =
    /^(?:(My Rules|내 규칙|나의 규칙)|Lens method|렌즈 원칙|렌즈 방법론)[:：] ?([\s\S]+)$/i.exec(
      block.text
    )
  if (command && command[2].trim()) {
    pending.set(sessionId, fingerprint(command[1] ? 'rules.set' : 'method', command[2]))
  }
}

export function takeLensInstruction(sessionId: string | undefined, request: LensRequest): boolean {
  if (!sessionId) {
    return false
  }
  const digest = pending.get(sessionId)
  pending.delete(sessionId)
  const { input, action } = request
  if (!digest || input?.userInstructed !== true) {
    return false
  }
  const only = (...fields: string[]) =>
    Object.keys(input).every((key) => key === 'userInstructed' || fields.includes(key))
  switch (action) {
    case 'rules.set':
      return (
        only('markdown', 'expectedRevision') &&
        typeof input.markdown === 'string' &&
        fingerprint(action, input.markdown) === digest
      )
    case 'rules.toggle':
      return (
        only('enabled', 'expectedRevision') &&
        typeof input.enabled === 'boolean' &&
        fingerprint(action, input.enabled) === digest
      )
    case 'page.create':
      return (
        only('kind', 'id', 'title', 'body') &&
        input.kind === 'method' &&
        typeof input.body === 'string' &&
        fingerprint('method', input.body) === digest
      )
    case 'page.patch': {
      if (
        !request.id?.startsWith('method/') ||
        !only('sections') ||
        !Array.isArray(input.sections) ||
        input.sections.length !== 1
      ) {
        return false
      }
      const step: unknown = input.sections[0]
      return (
        typeof step === 'object' &&
        !!step &&
        'op' in step &&
        step.op === 'append' &&
        'heading' in step &&
        (step.heading === 'Principles' || step.heading === '원칙') &&
        'markdown' in step &&
        typeof step.markdown === 'string' &&
        fingerprint('method', step.markdown) === digest
      )
    }
    default:
      return false
  }
}
