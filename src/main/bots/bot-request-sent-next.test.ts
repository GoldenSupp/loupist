import { expect, it } from 'vitest'
import { botRequestSentNext, type BotRequestRecord } from './bot-request-view'
import {
  BOT_REQUEST_UNREAD_NOTE,
  botRequestNotStartedText,
  sentRequestAwaitsWord
} from './bot-request-pending-view'

const record = (overrides: Partial<BotRequestRecord>): BotRequestRecord => ({
  fromBotId: 'asker',
  fromBotName: 'Asker',
  toBotId: 'helper',
  toBotName: 'Helper',
  purpose: 'handoff',
  depth: 1,
  askers: [],
  request: null,
  conversation: null,
  ...overrides
})

it('marks question and handoff receipts as unread', () => {
  for (const purpose of ['handoff', 'question'] as const) {
    const next = botRequestSentNext(record({ purpose }))
    expect(next).toContain(BOT_REQUEST_UNREAD_NOTE)
  }
})

it('status and room receipts promise nothing more', () => {
  expect(botRequestSentNext(record({ purpose: 'status' }))).not.toContain(BOT_REQUEST_UNREAD_NOTE)
  const group: NonNullable<BotRequestRecord['group']> = {
    id: 'room',
    rootRequestId: 'msg_root',
    rootSequence: 1,
    sourceSessionId: 'source',
    targetSessionId: 'target'
  }
  for (const purpose of ['handoff', 'question'] as const) {
    expect(botRequestSentNext(record({ purpose, group }))).not.toContain(BOT_REQUEST_UNREAD_NOTE)
  }
})

it('only a question or handoff to another computer gets the note', () => {
  expect(['question', 'handoff', 'status'].map(sentRequestAwaitsWord)).toEqual([true, true, false])
})

it('preserves the request identity and full provider reason in both failure paths', () => {
  const request = { id: 'msg_1', subject: 'Fix "it"\nnow' }
  const reason = 'Build failed.  Check @@42@@ at /opt/send/again. Send your message to try again.'
  for (const card of [false, true]) {
    const notice = botRequestNotStartedText(record({}), request, { card, reason })
    expect(notice).toContain('msg_1')
    expect(notice).toContain(String.raw`"Fix \"it\"\nnow"`)
    expect(notice).toContain(reason)
  }
})
