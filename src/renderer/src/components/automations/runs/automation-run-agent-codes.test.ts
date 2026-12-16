import { afterEach, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import {
  automationRunFailure,
  type AutomationAgentNamedFailureCode
} from '../../../../../shared/automations/history/automation-run-failure-copy'
import { automationRunErrorText } from './automation-run-error-copy'

// A name with replacement tokens proves substitution is one literal pass.
const agent = 'Codex Orca $& {{agent}}'

// The exact English hosts stored before the codes; skip coalescing keys on it.
const SENT_ENGLISH: [AutomationAgentNamedFailureCode, string][] = [
  [
    'agentDidNotReceiveQueuedPrompt',
    `${agent} did not receive this queued prompt. Open the chat before running again.`
  ],
  [
    'agentCouldNotConfirmPromptOpenChatRunningItAgain',
    `${agent} could not confirm this run's prompt. Open the chat before running it again.`
  ],
  [
    'agentCouldNotConfirmPromptOpenChat',
    `${agent} could not confirm this run's prompt. Open the chat before running again.`
  ],
  [
    'agentCouldNotConfirmPromptOpenRun',
    `${agent} could not confirm this run's prompt. Open the run before trying again.`
  ],
  [
    'agentInterruptedOpenChat',
    `${agent} was Interrupted. Open the chat or run the automation again.`
  ],
  ['agentDidNotComplete', `${agent} did not complete this run. Open the chat and try again.`],
  [
    'agentDidNotStartSlept',
    `${agent} did not start (the machine may have slept or startup timed out), so it never received this run's prompt. Run the automation again.`
  ],
  [
    'agentResultNotRecorded',
    `Loupist restarted before this run's result was recorded. Open ${agent}'s chat to see how it ended.`
  ],
  [
    'agentNoResultWithin6h',
    `${agent} did not report a result within 6 hours. Open the chat before running again.`
  ],
  [
    'agentUnconfirmedAfterRestart',
    `${agent} could not confirm this run after Loupist restarted. Open its workspace before running again.`
  ],
  [
    'agentStoppedReporting',
    `${agent} stopped reporting this run's result. Open the chat before running again.`
  ]
]

describe('automation run outcomes that name the agent', () => {
  afterEach(async () => {
    await setRendererUiLanguage('en')
  })

  it.each(SENT_ENGLISH)('%s keeps the English hosts already store', (code, english) => {
    expect(automationRunFailure(code, { agent })).toEqual({
      error: english,
      errorCode: code,
      errorParams: { agent }
    })
  })

  it.each(SENT_ENGLISH)(
    '%s preserves the agent literally across locales',
    async (code, english) => {
      const run = automationRunFailure(code, { agent })
      expect(automationRunErrorText(run)).toBe(english)
      await setRendererUiLanguage('zh-Hant')
      expect(automationRunErrorText(run)?.split(agent)).toHaveLength(2)
    }
  )

  it('keeps the missing command line in its English and translation', async () => {
    const missingCommandLine = 'claude --print'
    const run = automationRunFailure('agentCommandMissing', { missingCommandLine })
    expect(run.error).toBe(
      `Automation agent did not start; this host could not run its command (${missingCommandLine}).`
    )
    await setRendererUiLanguage('zh-Hant')
    expect(automationRunErrorText(run)).toBe(
      `自動化代理程式未啟動；此主機無法執行其命令（${missingCommandLine}）。`
    )
  })

  it('shows the stored English when the host sent no code or an unusable param', async () => {
    await setRendererUiLanguage('zh-Hant')
    const stored = `${agent} did not complete this run. Open the chat and try again.`
    expect(automationRunErrorText({ error: stored })).toBe(stored)
    expect(
      automationRunErrorText({ error: stored, errorCode: 'agentDidNotComplete', errorParams: {} })
    ).toBe(stored)
    expect(
      automationRunErrorText({
        error: stored,
        errorCode: 'agentDidNotComplete',
        errorParams: { agent: 7 }
      })
    ).toBe(stored)
  })
})
