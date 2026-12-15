import { afterEach, describe, expect, it, vi } from 'vitest'
import { redactOrchestrationCompatibilitySecrets } from '../../../shared/orchestration/orchestration-compatibility-evidence'
import { workspaceHandlers } from '../../aie/workspace'
import { RuntimeClient } from '../../runtime/client'
import { OrchestrationRequestEvidence } from './orchestration-compatibility-envelope'

const CHAT = '55555555-5555-4555-8555-555555555555'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the session a connector call names', () => {
  it('is sent with a bot chat’s reply, reaction and action, so the host can verify the chat', () => {
    const evidence = new OrchestrationRequestEvidence({ ORCA_AGENT_SESSION_ID: CHAT })
    for (const method of ['connector.act', 'connector.reply', 'connector.react']) {
      expect(
        evidence.envelopeFor(method, { remote: false, mutation: true, requestId: undefined })
          .orchestrationCompatibilityEvidence?.agentSessionId
      ).toBe(CHAT)
      // A session id names a chat only on its own host.
      expect(
        evidence.envelopeFor(method, { remote: true, mutation: true, requestId: undefined })
          .orchestrationCompatibilityEvidence
      ).toBeUndefined()
    }
  })

  it('carries authenticated session identity + caller token on investment CLI calls and fails closed when structured marker lacks identity', async () => {
    const authed = new OrchestrationRequestEvidence({
      ORCA_AGENT_SESSION_ID: CHAT,
      ORCA_AGENT_SESSION_CALLER_TOKEN: 'caller-secret-123',
      ORCA_STRUCTURED_SESSION: '1'
    })
    for (const method of ['investment.knowledge', 'investment.portfolio', 'investment.programs']) {
      const localEnvelope = authed.envelopeFor(method, {
        remote: false,
        mutation: false,
        requestId: undefined
      })
      expect(localEnvelope.orchestrationCompatibilityEvidence).toEqual({
        agentSessionId: CHAT,
        sessionCallerToken: 'caller-secret-123',
        structuredSession: true
      })
      expect(redactOrchestrationCompatibilitySecrets(localEnvelope)).toEqual({
        orchestrationCompatibilityEvidence: '[redacted]'
      })
      expect(
        redactOrchestrationCompatibilitySecrets(localEnvelope.orchestrationCompatibilityEvidence)
      ).toEqual({
        agentSessionId: CHAT,
        sessionCallerToken: '[redacted]',
        structuredSession: true
      })
      expect(
        authed.envelopeFor(method, { remote: true, mutation: false, requestId: undefined })
          .orchestrationCompatibilityEvidence
      ).toBeUndefined()
    }

    // Structured session missing ORCA_AGENT_SESSION_ID must still advertise structuredSession: true rather than downgrading to external shell.
    const missingId = new OrchestrationRequestEvidence({ ORCA_STRUCTURED_SESSION: '1' })
    expect(
      missingId.envelopeFor('investment.knowledge', {
        remote: false,
        mutation: false,
        requestId: undefined
      }).orchestrationCompatibilityEvidence
    ).toEqual({ structuredSession: true })

    // Ordinary external shell emits no session evidence.
    const external = new OrchestrationRequestEvidence({})
    expect(
      external.envelopeFor('investment.knowledge', {
        remote: false,
        mutation: false,
        requestId: undefined
      })
    ).toEqual({})

    // workspace CLI handler refuses a structured chat without session identity before calling runtime.
    vi.stubEnv('ORCA_STRUCTURED_SESSION', '1')
    vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
    const client = new RuntimeClient('/tmp/unused', 5_000, null, null)
    const call = vi.spyOn(client, 'call')
    await expect(
      workspaceHandlers['world list']!({
        client,
        flags: new Map([['workspace', 'ws-1']]),
        cwd: '/tmp',
        json: true
      })
    ).rejects.toThrow(/could not be identified/i)
    expect(call).not.toHaveBeenCalled()
  })
})
