import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatGmailDraft } from './google-write-format'

// Follow-up commands are quoted for the caller's shell; pin POSIX and the default CLI name.
beforeEach(() => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
  vi.stubEnv('ORCA_DEV_CLI_INVOCATION', undefined)
  vi.stubEnv('ORCA_USER_DATA_PATH', undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('Gmail draft output', () => {
  it('sends and revises the draft through the account and host that saved it', () => {
    const text = formatGmailDraft(
      {
        account: 'ada+work@acme.dev',
        ref: 'gmail:draft:d1',
        messageRef: 'gmail:msg:m1',
        threadRef: 'gmail:thread:t1',
        to: ['bob@acme.dev'],
        cc: [],
        bcc: [],
        subject: 'Hi',
        kind: 'new',
        updated: false,
        attachments: [],
        link: 'https://mail.google.com/mail/#drafts/m1'
      },
      '--environment build-server'
    )
    const actions = text.split('\n').at(-1)
    expect(actions).toContain(
      'loupist gmail send gmail:draft:d1 --account ada+work@acme.dev --environment build-server'
    )
    expect(actions).toContain(
      'loupist gmail draft --draft gmail:draft:d1 --account ada+work@acme.dev --environment build-server'
    )
  })
})
