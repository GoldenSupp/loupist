// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BotHostOutage } from '../use-bot-host-outage'
import type { BotSlackSetupStep } from './slack-setup-step'
import { slackSetupProblem, useResumeWhenHostReturns } from './SlackSetupProblem'

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const reconnecting: BotHostOutage = {
  kind: 'reconnecting',
  environmentId: 'build-box',
  reconnectable: true
}
const offline: BotHostOutage = { kind: 'offline', environmentId: 'build-box', reconnectable: true }

describe('Slack setup recovery', () => {
  it.each([reconnecting, offline])('routes a failed host request to the $kind server', (outage) => {
    expect(
      slackSetupProblem({ kind: 'failed', code: 'cloud_error', teamId: 'T1' }, outage)
    ).toEqual({
      kind: outage.kind,
      code: 'cloud_error',
      environmentId: 'build-box'
    })
  })

  it.each(['other-user', 'expired'] as const)(
    'keeps the workspace for a new link after %s',
    (kind) => {
      expect(slackSetupProblem({ kind, teamId: 'T1' }, reconnecting)).toEqual({
        kind,
        teamId: 'T1'
      })
    }
  )

  it('keeps token replacement on the originating desktop and workspace even during an outage', () => {
    const rejected = { kind: 'failed', code: 'grant_expired', teamId: 'T1' } as const
    expect(slackSetupProblem(rejected, reconnecting)).toStrictEqual({
      kind: 'token-rejected',
      code: 'grant_expired',
      teamId: 'T1'
    })
    expect(slackSetupProblem({ ...rejected, local: true }, reconnecting)).toStrictEqual({
      kind: 'token-rejected',
      code: 'grant_expired',
      teamId: 'T1',
      mine: true
    })
  })

  it('leaves other failures, and this computer’s own sign-in, to the existing one-line message', () => {
    expect(slackSetupProblem({ kind: 'failed', code: 'cloud_unreachable' }, null)).toBeNull()
    // Any refusal from Slack, not only the token's: its own words, not Replace token.
    expect(
      slackSetupProblem({ kind: 'failed', code: 'slack_refused', teamId: 'T1' }, null)
    ).toBeNull()
    expect(slackSetupProblem({ kind: 'failed', code: 'cloud_error' }, null)).toBeNull()
    expect(
      slackSetupProblem({ kind: 'failed', code: 'signed_out', local: true }, reconnecting)
    ).toBeNull()
  })
})

describe('resuming Slack setup once the server is back', () => {
  function Probe(props: {
    step: BotSlackSetupStep
    outage: BotHostOutage | null
    retry: (teamId?: string, handOff?: boolean) => Promise<void>
  }) {
    useResumeWhenHostReturns(props.step, props.outage, props.retry)
    return null
  }
  function harness() {
    const retry = vi.fn(async (_teamId?: string, _handOff?: boolean) => {})
    const at = (step: BotSlackSetupStep, outage: BotHostOutage | null) =>
      act(() => root.render(<Probe step={step} outage={outage} retry={retry} />))
    return { retry, at }
  }
  const stopped: BotHostOutage = { ...offline, reconnectable: false }
  const failed: BotSlackSetupStep = { kind: 'failed', code: 'cloud_error', teamId: 'T1' }

  it('checks the failed workspace again once, after the server answers', () => {
    const { retry, at } = harness()
    at(failed, reconnecting)
    expect(retry).not.toHaveBeenCalled()
    at(failed, null)
    at(failed, null)
    expect(retry).toHaveBeenCalledTimes(1)
    expect(retry).toHaveBeenCalledWith('T1', undefined)
  })

  it('resumes a hand-off as a hand-off', () => {
    const { retry, at } = harness()
    const handOff: BotSlackSetupStep = { ...failed, handOff: true }
    at(handOff, reconnecting)
    at(handOff, null)
    expect(retry).toHaveBeenCalledWith('T1', true)
  })

  it('resumes a request the server dropped and answered again before it failed', () => {
    const { retry, at } = harness()
    at({ kind: 'setting-up' }, reconnecting)
    at({ kind: 'setting-up' }, null)
    at(failed, null)
    expect(retry).toHaveBeenCalledWith('T1', undefined)
  })

  it('waits through an outage Reconnect cannot end, until the server answers', () => {
    const { retry, at } = harness()
    at(failed, reconnecting)
    at(failed, stopped)
    expect(retry).not.toHaveBeenCalled()
    at(failed, null)
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('does not repeat a failure the outage did not cause', () => {
    const { retry, at } = harness()
    at({ kind: 'setting-up' }, reconnecting)
    at({ kind: 'setting-up' }, null)
    at({ kind: 'failed', code: 'rate_limited', teamId: 'T1' }, null)
    const ownSignIn: BotSlackSetupStep = {
      kind: 'failed',
      code: 'signed_out',
      teamId: 'T1',
      local: true
    }
    at(ownSignIn, reconnecting)
    at(ownSignIn, null)
    expect(retry).not.toHaveBeenCalled()
  })

  it('leaves a failure shown before the outage alone, but resumes one that arrives during it', () => {
    const { retry, at } = harness()
    const earlier: BotSlackSetupStep = { kind: 'failed', code: 'cloud_error', teamId: 'T1' }
    at(earlier, null)
    at(earlier, reconnecting)
    at(earlier, null)
    expect(retry).not.toHaveBeenCalled()
    const during: BotSlackSetupStep = { kind: 'failed', code: 'cloud_error', teamId: 'T1' }
    at(during, reconnecting)
    at(during, null)
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('settles when the shown step is rebuilt on every render', () => {
    // The setup hook derives installed, other-user and expired afresh each render.
    function Rebuilt(props: { kind: 'installed' | 'other-user' | 'expired' }) {
      useResumeWhenHostReturns({ kind: props.kind, teamId: 'T1' }, null, async () => {})
      return null
    }
    for (const kind of ['installed', 'other-user', 'expired'] as const) {
      expect(() => act(() => root.render(<Rebuilt kind={kind} />))).not.toThrow()
    }
  })

  it('arms nothing for an outage during an idle step', () => {
    const { retry, at } = harness()
    at({ kind: 'pick', teamIds: ['T1'] }, reconnecting)
    at({ kind: 'pick', teamIds: ['T1'] }, null)
    at(failed, null)
    expect(retry).not.toHaveBeenCalled()
  })

  it('never shows the waiting screen for a failure it will not resume', () => {
    // Slack's own refusal while the server happens to be down keeps its own words.
    expect(
      slackSetupProblem({ kind: 'failed', code: 'rate_limited', teamId: 'T1' }, reconnecting)
    ).toBeNull()
  })
})
