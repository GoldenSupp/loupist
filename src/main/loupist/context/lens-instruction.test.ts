import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { LensRequest } from '../../../shared/loupist/lens-request'
import {
  clearLensInstruction,
  rememberLensInstruction,
  takeLensInstruction
} from './lens-instruction'

function typed(text: string): AgentJournalMessageItem {
  return {
    kind: 'message',
    role: 'user',
    typedBy: { by: 'host' },
    blocks: [{ type: 'text', text }]
  }
}

it('binds one rule write to the desktop user’s exact instruction, session and operation', () => {
  const request: LensRequest = {
    action: 'rules.set',
    input: { expectedRevision: 2, userInstructed: true, markdown: 'One\nTwo' }
  }
  const message = typed('My Rules: One\nTwo')
  rememberLensInstruction('a', message)
  expect(takeLensInstruction('b', request)).toBe(false)
  expect(takeLensInstruction('a', request)).toBe(true)
  expect(takeLensInstruction('a', request)).toBe(false)
  for (const edit of [{ markdown: 'One' }, { enabled: true }]) {
    rememberLensInstruction('a', message)
    expect(takeLensInstruction('a', { ...request, input: { ...request.input, ...edit } })).toBe(
      false
    )
  }
  for (const source of [
    { typedBy: undefined },
    { typedBy: { by: 'agent' as const } },
    { origin: 'automation-run' as const },
    { from: { kind: 'agent' as const, senders: [], orchestration: null } },
    { blocks: [...message.blocks, { type: 'text' as const, text: 'Another block' }] }
  ]) {
    rememberLensInstruction('a', message)
    rememberLensInstruction('a', { ...message, ...source })
    expect(takeLensInstruction('a', request)).toBe(false)
  }
  rememberLensInstruction('a', typed('내 규칙 켜기'))
  expect(
    takeLensInstruction('a', {
      action: 'rules.toggle',
      input: { enabled: true, expectedRevision: 3, userInstructed: true }
    })
  ).toBe(true)
  rememberLensInstruction('a', message)
  clearLensInstruction('a')
  expect(takeLensInstruction('a', request)).toBe(false)
})

it('allows the specified principle without extending the exception to other prose', () => {
  const message = typed('렌즈 원칙: 출처를 기록하기')
  const input = {
    userInstructed: true,
    kind: 'method',
    id: 'method/sources',
    title: '출처',
    body: '출처를 기록하기'
  }
  rememberLensInstruction('b', message)
  expect(takeLensInstruction('b', { action: 'page.create', input })).toBe(true)
  rememberLensInstruction('b', message)
  expect(
    takeLensInstruction('b', { action: 'page.create', input: { ...input, body: `${input.body}!` } })
  ).toBe(false)
  const append = { op: 'append', heading: '원칙', markdown: input.body }
  rememberLensInstruction('b', message)
  expect(
    takeLensInstruction('b', {
      action: 'page.patch',
      id: input.id,
      input: { userInstructed: true, sections: [append, { op: 'remove', heading: 'Earlier' }] }
    })
  ).toBe(false)
})
