import { authorized, configurationLifetime, onKnowledgeCommit } from '../aie/world/publisher'
import { evaluatedIdeas } from '../aie/lens/idea-watch'
import { deskRequest, lensDesk } from './knowledge/lens-desk'

import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { focused, notify } from './desktop-controls'
import { observeWorkspaceView, type Access, type desktopReader } from './workspace-access'
import type { StorageClient } from './storage/client'
import type { AutomationService } from '../automations/automation-service'
import { requireThat } from '../aie/contract'

export function desktopLens(
  storage: StorageClient,
  access: Access,
  signal: AbortSignal,
  editor: ReturnType<typeof desktopReader>
) {
  const { workspace, scope } = access
  const desk = lensDesk(storage, scope, {
    current: () => access.current() && !signal.aborted,
    changed: (alert) => notify({ workspace, domain: 'knowledge', lensAlert: alert }),
    query: (request) =>
      editor('world', async (context) => {
        const { page } = await authorized(
          context,
          { scope: context.scope, purpose: 'graph', retrieval: { request, desktop: true } },
          context.signal
        )
        requireThat(page, 'unavailable')
        return page
      }),
    ideas: () =>
      editor('lens', async (context) => {
        const { publication } = await authorized(
          context,
          { scope: context.scope, purpose: 'graph' },
          context.signal
        )
        const input = publication?.lens?.input
        return input
          ? { seq: input.head.seq, findings: evaluatedIdeas(input, context.signal) }
          : { seq: 0, findings: [] }
      })
  })
  let release: (() => void) | undefined
  let generation = 0
  function revoke() {
    generation++
    release?.()
    release = undefined
    desk.revoke()
  }
  const invalidate = () => {
    revoke()
    notify({ workspace, domain: 'knowledge', revoked: true })
  }
  async function run(request: Parameters<typeof desk.run>[0]) {
    const grant = configurationLifetime()
    if (!release && (request.action === 'watch' || request.action === 'follow')) {
      const turn = generation
      const dispose = await observeWorkspaceView(
        access,
        request.action === 'watch' ? 'lens' : 'world',
        invalidate
      )
      const live = turn === generation && !grant.aborted && !signal.aborted && access.current()
      if (!live || release) {
        dispose()
        requireThat(live, 'denied')
      } else {
        grant.addEventListener('abort', invalidate, { once: true })
        release = () => {
          dispose()
          grant.removeEventListener('abort', invalidate)
        }
      }
    }
    const result = await desk.run(request)
    requireThat(!grant.aborted, 'denied')
    if (request.action === 'stop' && !result.watches.length) {
      revoke()
    }
    return result
  }
  return { run, refresh: desk.refresh, revoke }
}

type Room = { workspace: string; desk: ReturnType<typeof desktopLens> }
export function bindLens(
  service: AutomationService | null,
  rooms: ReadonlyMap<string, Room>,
  resolve: (selector: string, event: IpcMainInvokeEvent) => Promise<{ target: Room; a: Access }>
) {
  const unsubscribe = service?.addTickListener(async () => {
    for (const target of rooms.values()) {
      await target.desk.refresh('tick')
    }
  })
  const uncommit = onKnowledgeCommit((scope) => {
    for (const target of rooms.values()) {
      if (target.workspace === scope.workspace) {
        notify({ workspace: target.workspace, domain: 'knowledge' })
        void target.desk.refresh('commit')
      }
    }
  })
  ipcMain.handle('loupist:lensDesk', async (event, input) => {
    const request = deskRequest.parse(input)
    const { target, a } = await resolve(request.selector, event)
    if (request.action !== 'read') {
      focused()
    }
    const result = await target.desk.run(request)
    requireThat(a.current(), 'denied')
    return result
  })

  return () => {
    unsubscribe?.()
    uncommit()
    ipcMain.removeHandler('loupist:lensDesk')
  }
}
