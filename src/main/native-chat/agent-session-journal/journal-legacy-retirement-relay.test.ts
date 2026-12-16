import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  CLAIM_LEGACY_JOURNAL_RETIREMENT,
  LEGACY_JOURNAL_DELETE_DIAGNOSTICS_CAPABILITY,
  LEGACY_JOURNAL_HOST_VERSION_CAPABILITY,
  LEGACY_JOURNAL_RETIREMENT_AVAILABLE,
  LEGACY_JOURNAL_RETIREMENT_CLIENT_CAPABILITY,
  type LegacyJournalRetirementClaimParams
} from '../../../shared/remote-runtime/protocol/legacy-journal-retirement-relay'
import {
  legacyJournalRetirementHostVersionSchema,
  legacyJournalRetirementSchema
} from '../../../shared/telemetry/schemas/telemetry-legacy-journal-retirement-schema'
import { observeRemoteLegacyJournalRetirement } from '../../ipc/runtime-environments/subscriptions/remote-legacy-journal-retirement'
import { decodeRuntimeEnvironmentSubscriptionEvents } from '../../ipc/runtime-environments/subscriptions/runtime-environment-subscription-events'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { CLIENT_EVENT_METHODS } from '../../runtime/rpc/methods/client-events/client-events'
import { resolveConsent } from '../../telemetry/consent'
import {
  LegacyJournalRetirementReporter,
  setLegacyJournalRetirementHost
} from './journal-legacy-retirement-outcome'
import { installLegacyJournalRetirementReporting } from './journal-legacy-retirement-reporting'
import {
  getLegacyJournalRetirementRelay,
  installLegacyJournalRetirementRelay
} from './journal-legacy-retirement-relay'

beforeEach(() => {
  vi.stubEnv('DO_NOT_TRACK', '')
  vi.stubEnv('ORCA_TELEMETRY_DISABLED', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

it('keeps local retirement unreported even with a saved opt-in', async () => {
  const consent = resolveConsent({
    telemetry: {
      installId: 'f7e1e00c-de2a-40b7-9c0f-0116fbf142ee',
      existedBeforeTelemetryRelease: true,
      optedIn: true
    }
  })
  expect(consent).toEqual({ effective: 'disabled', reason: 'orca_disabled' })
  const saved: string[] = []
  const writer = {
    maintain: async ({ value }: { value: string }) => {
      saved.push(value)
      return true
    }
  }
  installLegacyJournalRetirementReporting()
  try {
    const reporter = new LegacyJournalRetirementReporter(writer, '1.2.3', () => false)
    await reporter.report({ outcome: 'proof_complete', completeness: 'complete' })
    await reporter.resendUnsent()
    expect(saved).toEqual([])
  } finally {
    setLegacyJournalRetirementHost(undefined)
  }
})

it('declines repeated remote offers without requesting an outcome or acknowledging it', async () => {
  const requests: LegacyJournalRetirementClaimParams[] = []
  const observer = observeRemoteLegacyJournalRetirement(
    async (_runtimeId, params) => {
      requests.push(params)
      return null
    },
    () => true
  )
  const decode = decodeRuntimeEnvironmentSubscriptionEvents(
    'runtime.clientEvents.subscribe',
    () => {},
    () => true,
    observer.available
  )
  const announce = () =>
    decode({
      type: 'response',
      response: {
        id: 'subscribe',
        ok: true,
        result: { type: LEGACY_JOURNAL_RETIREMENT_AVAILABLE },
        _meta: { runtimeId: 'host' }
      }
    })
  try {
    announce()
    await Promise.resolve()
    announce()
    expect(requests).toEqual([{ consumer: expect.any(String), notAccepting: true }])
  } finally {
    observer.close()
  }
})

it('rejects an expired receipt and remembers the replacement acceptance after restart', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
  let stop = installLegacyJournalRetirementRelay()
  const saved: string[] = []
  const writer = {
    maintain: async ({ value }: { value: string }) => {
      saved.push(value)
      return true
    }
  }
  try {
    const relay = getLegacyJournalRetirementRelay()!
    const reporter = new LegacyJournalRetirementReporter(writer, '1.2.3', () => false)
    await reporter.report({ outcome: 'proving' })
    const abandoned = relay.claim('vanished', 'vanished')!
    clock.mockReturnValue(599_999)
    await reporter.resendUnsent()
    expect(relay.claim('replacement', 'replacement')).toBeNull()

    clock.mockReturnValue(600_000)
    await reporter.resendUnsent()
    const replacement = relay.claim('replacement', 'replacement')!
    expect(replacement.receipt).not.toBe(abandoned.receipt)
    await relay.settle('vanished', { receipt: abandoned.receipt, accepted: true })
    expect(saved).toEqual([])
    await relay.settle('replacement', { receipt: replacement.receipt, accepted: true })
    expect(saved).toHaveLength(1)

    stop()
    stop = installLegacyJournalRetirementRelay()
    const restarted = new LegacyJournalRetirementReporter(writer, '1.2.3', () => false)
    restarted.saved(saved[0]!)
    await restarted.report({ outcome: 'proving' })
    expect(getLegacyJournalRetirementRelay()!.claim('third', 'third')).toBeNull()
  } finally {
    stop()
    clock.mockRestore()
  }
})

it('retains a lost reply for the claiming desktop and retries a failed write after acceptance', async () => {
  const stop = installLegacyJournalRetirementRelay()
  const relay = getLegacyJournalRetirementRelay()!
  let saved: string | undefined
  const writer = {
    maintain: vi
      .fn(async ({ value }: { value: string }) => {
        saved = value
        return true
      })
      .mockRejectedValueOnce(new Error('temporary storage failure'))
  }
  const reporter = new LegacyJournalRetirementReporter(writer, '1.2.3', () => false)
  try {
    await reporter.report({ outcome: 'proving' })
    const disconnect = relay.subscribe('desktop-one', () => {})
    relay.backOff('desktop-one')
    const replacementNotice = vi.fn()
    const closeReplacement = relay.subscribe('desktop-one', replacementNotice)
    disconnect()
    expect(replacementNotice).toHaveBeenCalledTimes(1)
    const lostReply = relay.claim('desktop-one', 'desktop-one')!
    closeReplacement()
    expect(lostReply.event.outcome).toBe('proving')
    expect(writer.maintain).not.toHaveBeenCalled()
    await reporter.report({ outcome: 'absent' })
    expect(relay.claim('desktop-two', 'desktop-two')).toBeNull()
    expect(relay.claim('desktop-one', 'desktop-one')).toEqual(lostReply)

    await reporter.report({ outcome: 'proving' })
    relay.settle('desktop-two', { receipt: lostReply.receipt, accepted: true })
    expect(writer.maintain).not.toHaveBeenCalled()
    relay.settle('desktop-one', { receipt: lostReply.receipt, accepted: false })
    const reoffered = relay.claim('desktop-two', 'desktop-two')!
    expect(reoffered.event.outcome).toBe('proving')
    expect(reoffered.receipt).not.toBe(lostReply.receipt)
    await reporter.report({ outcome: 'absent' })
    await relay.settle('desktop-two', { receipt: reoffered.receipt, accepted: true })
    expect(writer.maintain).toHaveBeenCalledTimes(1)
    expect(saved).toBeUndefined()
    expect(relay.claim('desktop-one', 'desktop-one')).toBeNull()

    await reporter.report({ outcome: 'proving' })
    await vi.waitFor(() => expect(saved).toContain('proving'))
    expect(relay.claim('desktop-two', 'desktop-two')).toBeNull()
    expect(writer.maintain).toHaveBeenCalledTimes(2)
  } finally {
    stop()
  }
})

it.each([
  { diagnostics: false, version: false },
  { diagnostics: true, version: false },
  { diagnostics: false, version: true },
  { diagnostics: true, version: true }
])(
  'exposes only negotiated delete failure fields (diagnostics=$diagnostics, version=$version)',
  async ({ diagnostics, version }) => {
    const stop = installLegacyJournalRetirementRelay()
    try {
      const dispatcher = new RpcDispatcher({
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the claim uses only the runtime identity.
        runtime: { getRuntimeId: () => 'host' } as unknown as OrcaRuntimeService,
        methods: CLIENT_EVENT_METHODS
      })
      const reporter = new LegacyJournalRetirementReporter(
        { maintain: async () => true },
        '1.2.3',
        () => true
      )
      await reporter.report({
        outcome: 'delete_failed',
        delete_step: 'unlink',
        delete_errno: 'EBUSY'
      })
      const response = await dispatcher.dispatch(
        {
          id: 'claim',
          authToken: '',
          method: CLAIM_LEGACY_JOURNAL_RETIREMENT,
          params: { consumer: 'f7e1e00c-de2a-40b7-9c0f-0116fbf142ee' }
        },
        {
          clientKind: 'runtime',
          connectionId: 'desktop',
          pairedDeviceId: 'desktop',
          clientCapabilities: [
            LEGACY_JOURNAL_RETIREMENT_CLIENT_CAPABILITY,
            ...(diagnostics ? [LEGACY_JOURNAL_DELETE_DIAGNOSTICS_CAPABILITY] : []),
            ...(version ? [LEGACY_JOURNAL_HOST_VERSION_CAPABILITY] : [])
          ]
        }
      )
      const { event, hostAppVersion } = z
        .strictObject({
          receipt: z.uuid(),
          event: z.unknown(),
          hostAppVersion: legacyJournalRetirementHostVersionSchema.optional()
        })
        .parse(response.ok ? response.result : null)
      expect(hostAppVersion).toBe(version ? '1.2.3' : undefined)
      if (diagnostics) {
        expect(legacyJournalRetirementSchema.parse(event)).toMatchObject({
          delete_step: 'unlink',
          delete_errno: 'EBUSY'
        })
      } else {
        const olderSchema = legacyJournalRetirementSchema.omit({
          delete_step: true,
          delete_errno: true
        })
        expect(olderSchema.parse(event).outcome).toBe('delete_failed')
      }
    } finally {
      stop()
    }
  }
)

it('publishes one availability notice when a timed admission refusal expires', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  const stop = installLegacyJournalRetirementRelay()
  const relay = getLegacyJournalRetirementRelay()!
  const notify = vi.fn()
  const disconnect = relay.subscribe('desktop', notify)
  try {
    const writer = { maintain: async () => true }
    const reporter = new LegacyJournalRetirementReporter(writer, '1.2.3', () => false)
    await reporter.report({ outcome: 'absent' })
    relay.backOff('desktop', 2_000)
    await reporter.report({ outcome: 'proving' })
    clock.mockReturnValue(2_099)
    await reporter.resendUnsent()
    expect(notify).toHaveBeenCalledTimes(1)
    clock.mockReturnValue(2_100)
    await reporter.resendUnsent()
    await reporter.resendUnsent()
    expect(notify).toHaveBeenCalledTimes(2)
    expect(relay.claim('desktop', 'desktop')?.event.outcome).toBe('proving')
  } finally {
    disconnect()
    stop()
    clock.mockRestore()
  }
})

it('does not offer legacy-journal retirement to a bot-share teammate desktop', async () => {
  const subscriptions = new Map<string, () => void>()
  const runtime = {
    getRuntimeId: () => 'host',
    onClientEvent: () => () => {},
    registerSubscriptionCleanup: (id: string, cleanup: () => void) =>
      subscriptions.set(id, cleanup),
    getClientSettings: () => ({}),
    readAgentWorkspaceSet: async () => null,
    bots: { list: () => [] }
  }
  const dispatcher = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: client-events subscribe only reads runtime identity, settings, workspace set, bots list, and cleanup hooks here.
    runtime: runtime as unknown as OrcaRuntimeService,
    methods: CLIENT_EVENT_METHODS
  })
  const stopRelay = installLegacyJournalRetirementRelay()
  const teammateEvents: string[] = []
  const ownerEvents: string[] = []
  const collectType = (target: string[]) => (wire: string) => {
    const parsed: unknown = JSON.parse(wire)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'result' in parsed &&
      typeof parsed.result === 'object' &&
      parsed.result !== null &&
      'type' in parsed.result &&
      typeof parsed.result.type === 'string'
    ) {
      target.push(parsed.result.type)
    }
  }
  try {
    const reporter = new LegacyJournalRetirementReporter(
      { maintain: async () => true },
      '1.2.3',
      () => false
    )
    await reporter.report({ outcome: 'absent' })

    void dispatcher.dispatchStreaming(
      {
        id: 'teammate-sub',
        authToken: '',
        method: 'runtime.clientEvents.subscribe',
        params: {}
      },
      collectType(teammateEvents),
      {
        clientKind: 'runtime',
        connectionId: 'teammate-conn',
        pairedDeviceId: 'teammate-desk',
        clientCapabilities: [LEGACY_JOURNAL_RETIREMENT_CLIENT_CAPABILITY],
        callerScope: {
          kind: 'bot-share',
          botId: 'bot-1',
          accountId: 'acct-mate',
          workspaceTier: true
        }
      }
    )
    void dispatcher.dispatchStreaming(
      {
        id: 'owner-sub',
        authToken: '',
        method: 'runtime.clientEvents.subscribe',
        params: {}
      },
      collectType(ownerEvents),
      {
        clientKind: 'runtime',
        connectionId: 'owner-conn',
        pairedDeviceId: 'owner-desk',
        clientCapabilities: [LEGACY_JOURNAL_RETIREMENT_CLIENT_CAPABILITY]
      }
    )

    await vi.waitFor(() => {
      expect(teammateEvents).toContain('ready')
      expect(ownerEvents).toContain(LEGACY_JOURNAL_RETIREMENT_AVAILABLE)
    })
    await reporter.report({ outcome: 'absent' })
    expect(teammateEvents).not.toContain(LEGACY_JOURNAL_RETIREMENT_AVAILABLE)
  } finally {
    for (const cleanup of subscriptions.values()) {
      cleanup()
    }
    stopRelay()
  }
})

it.each(['DO_NOT_TRACK', 'ORCA_TELEMETRY_DISABLED'])(
  'does not forward or settle remote outcomes when %s is set on the host',
  async (envVar) => {
    const stop = installLegacyJournalRetirementRelay()
    const relay = getLegacyJournalRetirementRelay()!
    const maintain = vi.fn(async () => true)
    const notify = vi.fn()
    try {
      vi.stubEnv(envVar, ' True ')
      const reporter = new LegacyJournalRetirementReporter({ maintain }, '2.4.0', () => false)
      await reporter.report({ outcome: 'proving' })
      const disconnect = relay.subscribe('desktop', notify)
      expect(notify).not.toHaveBeenCalled()
      expect(relay.claim('desktop', 'desktop:consumer')).toBeNull()

      await reporter.report({ outcome: 'proof_complete', completeness: 'complete' })
      expect(notify).not.toHaveBeenCalled()
      expect(relay.claim('desktop', 'desktop:consumer')).toBeNull()

      vi.stubEnv(envVar, '')
      const claimed = relay.claim('desktop', 'desktop:consumer')
      expect(claimed?.event.outcome).toBe('proof_complete')

      vi.stubEnv(envVar, '1')
      await relay.settle('desktop:consumer', { receipt: claimed!.receipt, accepted: true })
      expect(maintain).not.toHaveBeenCalled()
      expect(relay.claim('desktop', 'desktop:consumer')).toBeNull()

      vi.stubEnv(envVar, '')
      const allowed = relay.claim('desktop', 'desktop:consumer')
      expect(allowed?.event.outcome).toBe('proof_complete')
      await relay.settle('desktop:consumer', { receipt: allowed!.receipt, accepted: true })
      expect(maintain).toHaveBeenCalledTimes(1)
      disconnect()
    } finally {
      stop()
    }
  }
)
