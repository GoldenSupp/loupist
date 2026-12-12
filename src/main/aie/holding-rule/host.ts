import { randomUUID } from 'node:crypto'
import { dialog, Notification, type BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  holdingRule,
  type HoldingRule,
  type HoldingStatus
} from '../../../shared/automations/holding-rule'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key, requireThat } from '../contract'
import type { SavedObservation } from '../portfolio/saved-channel'
import { profileReceipts } from '../receipt-client'
import { deliverHolding, existingChat, type Chat } from './destinations'
import type { HoldingEvent } from './receipts'
import { holdingRulesEnabled } from './qualification'

const command = lazyZodSchema(() =>
  z.union([
    z.strictObject({ action: z.literal('stage'), rule: holdingRule }),
    z.strictObject({ action: z.enum(['status', 'pause', 'stop']) })
  ])
)

type Binding = {
  rule: HoldingRule
  life: AbortController
  source?: { id: string; route: string; generation: number; chat?: Chat }
  busy: boolean
}

async function consent(
  window: BrowserWindow,
  o: SavedObservation,
  rule: HoldingRule,
  chat: Chat | undefined,
  signal: AbortSignal
) {
  const { mode, minimum, holdSeconds, suppressSeconds } = rule
  const { profile, owner } = o.destination
  const destinations: string[] = []
  if (mode === 'program' || mode === 'continue') {
    destinations.push('Run /usr/bin/awk with quantity signs only to check for negative holdings.')
  }
  if (chat) {
    destinations.push(
      `Send ${mode === 'continue' ? 'the verified result' : 'a threshold notice'} to this existing ${chat.agent} chat (${o.view.scope.sessionId}). This can start a paid model turn.`
    )
  }
  if (mode === 'notify') {
    destinations.push('Show a local system notification without portfolio details.')
  }
  for (const detail of [
    `Watch confirmed saves of at least ${minimum} positions. Hold for ${holdSeconds}s across saves and suppress repeats for ${suppressSeconds}s. Closing saved holdings ends consent.`,
    ...destinations
  ]) {
    if (signal.aborted || !o.current()) {
      return false
    }
    const result = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Allow this local holdings rule?',
      detail: [profile, owner, detail].join('\n'),
      buttons: ['Cancel', 'Allow'],
      defaultId: 0,
      cancelId: 0,
      checkboxLabel: 'Allow for this session',
      checkboxChecked: false,
      signal
    })
    if (result.response !== 1 || !result.checkboxChecked) {
      return false
    }
  }
  return true
}

export function createHoldingHost() {
  let active: Binding | undefined
  let status: HoldingStatus = 'stopped'
  function stop(reason: HoldingStatus) {
    const last = active
    active = undefined
    status = reason
    last?.life.abort()
  }
  function control(raw: unknown): HoldingStatus {
    if (!holdingRulesEnabled()) {
      return 'unsupported'
    }
    const parsed = command.safeParse(raw)
    if (!parsed.success) {
      return 'refused'
    }
    const request = parsed.data
    if (request.action === 'pause') {
      stop('paused')
    }
    if (request.action === 'stop') {
      stop('stopped')
    }
    if (request.action === 'stage') {
      stop('waiting')
      active = { rule: request.rule, life: new AbortController(), busy: false }
    }
    return status
  }

  async function observe(window: BrowserWindow, o: SavedObservation, b: Binding) {
    if (b.busy) {
      stop('paused')
      return
    }
    b.busy = true
    let reserved = false
    try {
      const { scope, revision, view } = o
      const { mode } = b.rule
      const id = key('holding-source', scope, view.scope)
      const signal = AbortSignal.any([b.life.signal, o.signal])
      function check() {
        requireThat(
          holdingRulesEnabled() && active === b && !signal.aborted && o.current(),
          'denied'
        )
        requireThat(Date.now() >= o.committedAt && Date.now() - o.committedAt <= 120000, 'late')
        const chat = b.source?.chat
        if (chat) {
          const now = existingChat(o)
          requireThat(
            now.agent === chat.agent && now.host === chat.host && now.fence === chat.fence,
            'offline'
          )
        }
        if (mode === 'notify') {
          requireThat(Notification.isSupported(), 'offline')
        }
      }
      async function fresh() {
        check()
        requireThat(await o.verifyHead(), 'stale')
        check()
      }
      requireThat(
        view.scope.host === 'local' &&
          view.scope.sourceId === 'saved-manual' &&
          view.scope.origin === 'conversation' &&
          view.scope.routeId === 'desktop' &&
          view.scope.mode === 'live' &&
          view.head?.revision === revision &&
          o.previousRevision + 1 === revision &&
          !o.lifetime.aborted,
        'denied'
      )
      if (!b.source) {
        const chat = mode === 'chat' || mode === 'continue' ? existingChat(o) : undefined
        b.source = { id, generation: revision, route: key('holding-grant', id, randomUUID()), chat }
        o.lifetime.addEventListener(
          'abort',
          () => {
            if (active === b) {
              stop('paused')
            }
          },
          { once: true, signal: b.life.signal }
        )
        status = 'review'
        check()
        requireThat(await consent(window, o, b.rule, chat, signal), 'denied')
      }
      requireThat(b.source.id === id, 'denied')
      check()
      const event: HoldingEvent = {
        holding: b.rule,
        kind: view.scope.kind,
        scope,
        route: b.source.route,
        generation: b.source.generation,
        revision,
        observedAt: o.committedAt,
        positions: view.positions.length
      }
      const owner = profileReceipts(o.directory)
      await fresh()
      const receipt = await owner.event(event, check)
      requireThat(receipt.action === 'holding', 'unverified')
      const run = receipt.reservation
      if (!run) {
        if (active !== b) {
          return
        }
        const { reason } = receipt
        if (reason === 'gap' || reason === 'late') {
          stop(reason)
        } else if (reason === 'reconcile') {
          stop('uncertain')
        } else if (reason === 'holding' || reason === 'suppressed') {
          status = reason
        } else if (reason === 'rearmed' || reason === 'latched' || reason === 'duplicate') {
          status = 'armed'
        } else {
          stop('refused')
        }
        return
      }
      reserved = true
      const result = await deliverHolding(o, event, run, b.source.chat, signal, check, fresh)
      await fresh()
      const ack = await owner.event({ ...event, settlement: run }, check)
      check()
      requireThat(
        ack.action === 'holding' &&
          ack.reason === 'settled' &&
          ack.reservation?.runId === run.runId &&
          ack.reservation.requestId === run.requestId,
        'unverified'
      )
      status = result
    } catch (error) {
      if (active === b) {
        const reason = error instanceof Error ? error.message : ''
        stop(
          reserved || reason === 'unavailable'
            ? 'uncertain'
            : reason === 'offline' || reason === 'late'
              ? reason
              : 'refused'
        )
      }
    } finally {
      b.busy = false
    }
  }

  return {
    control,
    close: () => stop('stopped'),
    receive(window: BrowserWindow, o: SavedObservation) {
      if (active && holdingRulesEnabled()) {
        return observe(window, o, active)
      }
      return undefined
    }
  }
}
