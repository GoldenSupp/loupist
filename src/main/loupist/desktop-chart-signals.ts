import {
  acceptsWorkspaceSignal,
  canWakeFromSignal
} from '../../shared/automations/workspace-signal'
import type { ChartRequest } from '../../shared/rpc-contract/chart-params'
import type { mainProcessState } from '../startup/main-process-state'
import { requireThat } from './contract'
import { focused } from './desktop-controls'

export function createChartSignals(state: typeof mainProcessState) {
  let starts: number[] = []
  async function wake(id: string, workspace: string) {
    const { store, core } = state
    const now = Date.now()
    starts = starts.filter((at) => now - at < 60_000)
    if (!store || !core.automations?.wakeGate.settled() || starts.length >= 8) {
      return
    }
    const automation = store.listAutomations().find((entry) => entry.id === id)
    if (
      !automation ||
      !acceptsWorkspaceSignal(automation, workspace) ||
      !canWakeFromSignal(store.listAutomationRuns(id), now)
    ) {
      return
    }
    store.assertAutomationOwnerFence({
      id,
      expectedOwner: { selector: { kind: 'self' } },
      operation: 'execute'
    })
    starts.push(now)
    // runNow writes the pending row before its first await, closing concurrent admission.
    await core.automations.runNow(id, undefined, 'event')
  }

  return {
    check({ command }: ChartRequest, author: 'user' | 'agent', workspace: string) {
      if (command.action !== 'study-update' || command.signal === undefined) {
        return
      }
      requireThat(author === 'user', 'denied')
      if (command.signal) {
        focused()
        const automation = state.core.runtime?.showAutomation(command.signal.automationId, {
          selector: { kind: 'self' }
        })
        requireThat(
          automation && acceptsWorkspaceSignal(automation, workspace),
          'Automation unavailable'
        )
      }
    },
    publish(ids: string[] | undefined, workspace: string, current: () => boolean) {
      for (const id of ids ?? []) {
        if (!current() || state.isQuitting) {
          return
        }
        void wake(id, workspace).catch(() => {
          // A rejected wake does not change the committed feed receipt.
        })
      }
    }
  }
}
