import { setImmediate } from 'node:timers/promises'
import { authorized, configurationLifetime, onKnowledgeCommit } from './world/publisher'
import { evaluatedIdeas } from './lens/idea-watch'
import { deskRequest, lensDesk } from './knowledge/lens-desk'

import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { focused, notify } from './desktop-controls'
import type { Access, desktopReader } from './workspace-access'
import type { StorageClient } from './storage/client'
import type { AutomationService } from '../automations/automation-service'
import { requireThat } from './contract'
import type { LensHost } from './lens-wiki/service'

export function lensHost(
  access: Access,
  signal: AbortSignal,
  actor: LensHost['actor'],
  current = access.current
): LensHost {
  return {
    profileDir: access.directory,
    scopeKey: access.project,
    access: { ...access, current },
    signal,
    actor,
    current: () => !signal.aborted && current()
  }
}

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
  function revoke() {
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
      const live = !grant.aborted && !signal.aborted && access.current()
      if (!live) {
        requireThat(live, 'denied')
      } else {
        grant.addEventListener('abort', invalidate, { once: true })
        release = () => {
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
  async function refreshWiki() {
    // Allow the writer to close its previous World visibility epoch first.
    await setImmediate()
    const { onWorldCommit } = await import('./lens-wiki/service')
    const host = lensHost(access, signal, 'user')
    return host.current() && (await onWorldCommit(host))
  }
  return { run, refresh: desk.refresh, refreshWiki, revoke }
}

type Room = {
  workspace: string
  worldOwner: string
  current: () => boolean
  desk: ReturnType<typeof desktopLens>
}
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
    let refresh: Promise<boolean> | undefined
    for (const target of rooms.values()) {
      if (target.current() && target.worldOwner === scope.owner && scope.kind === 'project') {
        notify({ workspace: target.workspace, domain: 'knowledge' })
        void target.desk.refresh('commit')
        if (scope.view === 'world') {
          refresh ??= target.desk.refreshWiki().catch(() => false)
          void refresh.then((alert) => {
            if (alert && target.current()) {
              notify({ workspace: target.workspace, domain: 'knowledge', lensAlert: true })
            }
          })
        }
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
