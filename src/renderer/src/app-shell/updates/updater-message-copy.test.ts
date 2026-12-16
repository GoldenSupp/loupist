import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  UPDATER_FAILURE_COPY,
  updaterCodedMessage,
  type UpdaterFailureCode
} from '../../../../shared/updater/updater-failure-copy'
import { updaterMessageText } from './updater-message-copy'

// Why a holder: vi.mock is hoisted above this module's imports, so the catalog loads after them.
const zhHant = vi.hoisted((): Record<string, string> => ({}))

vi.mock('@/i18n/i18n', () => ({
  translate: (key: string, fallback: string, options?: Record<string, string>) =>
    (zhHant[key.replace('updates.failure.', '')] ?? fallback).replace(
      /\{\{(\w+)\}\}/g,
      (_, name: string) => options?.[name] ?? ''
    )
}))

Object.assign(
  zhHant,
  JSON.parse(readFileSync(new URL('../../i18n/locales/zh-Hant.json', import.meta.url), 'utf8'))
    .updates.failure
)

const CODES = [
  'restartToInstallFailedMac',
  'installerStartFailed',
  'runningInstancesCheckFailed',
  'serveRestartPrepareFailed',
  'serveNotSupervised',
  'serveUpdateIncomplete'
] as const satisfies readonly UpdaterFailureCode[]

const REASON = { reason: 'Could not invoke the native updater.' }

describe('updater install and serve failure codes', () => {
  it.each(CODES)('preserves %s across host encoding and desktop translation', (code) => {
    const coded = updaterCodedMessage(code, REASON)
    expect(coded.messageCode).toBe(code)
    expect(coded.messageParams).toEqual(REASON)
    if (code === 'serveUpdateIncomplete') {
      expect(coded.message).toContain(REASON.reason)
    }
    const text = updaterMessageText(coded)
    expect(text).toBe(zhHant[code]?.replace('{{reason}}', REASON.reason))
    expect(text).not.toBe(coded.message)
  })

  it('keeps the host English for an older host, an unknown code, or a missing reason', () => {
    const message = UPDATER_FAILURE_COPY.installerStartFailed
    expect(updaterMessageText({ message })).toBe(message)
    expect(updaterMessageText({ message, messageCode: 'newerHostCode' })).toBe(message)
    expect(
      updaterMessageText({
        message: 'The server update did not complete: x',
        messageCode: 'serveUpdateIncomplete'
      })
    ).toBe('The server update did not complete: x')
  })
})
