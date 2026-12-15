import { dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import {
  ProgramParams,
  DesktopProgramControl,
  type ProgramRequest
} from '../../shared/rpc-contract/program-params'
import type { mainProcessState } from '../startup/main-process-state'
import type { RpcContext } from '../runtime/rpc/core'
import { translateMain } from '../i18n/main-i18n'
import { requireThat } from './contract'
import { focused, notify } from './desktop-controls'
import { desktopKnowledgeSignal } from './lifetime'
import type { StorageClient } from './storage/client'
import { workspaceAccess } from './workspace-access'
import { localPrograms } from './programs'

export function desktopPrograms(
  state: typeof mainProcessState,
  storage: StorageClient,
  current: () => boolean,
  trusted: (event: IpcMainInvokeEvent) => boolean
) {
  let lifetime = new AbortController()
  const createPrograms = () =>
    localPrograms(
      storage,
      (workspace) => notify({ workspace, domain: 'programs' }),
      async (p) => {
        const result = await dialog.showMessageBox(focused(), {
          type: 'warning',
          message: translateMain(
            'investment.programs.confirmCommand',
            'Allow this program to run even if its dependencies change?'
          ),
          buttons: [
            translateMain('investment.programs.cancelRun', 'Cancel'),
            translateMain('investment.programs.allowRun', 'Approve')
          ],
          cancelId: 0,
          defaultId: 0,
          detail: [
            JSON.stringify([p.command, ...p.args]),
            p.cwd,
            p.schedule,
            p.file,
            translateMain(
              'investment.programs.commandRisk',
              'Loupist checks known local files before scheduled runs. Commands found on PATH, package scripts and dependencies can change without another prompt. Approval continues until you stop the program.'
            )
          ]
            .filter(Boolean)
            .join('\n')
        })
        return result.response === 1
      }
    )
  let programs = createPrograms()
  const retiring = new Set<Promise<void>>()
  async function programOwner(selector: string, event?: IpcMainInvokeEvent, ctx?: RpcContext) {
    const active = lifetime
    return workspaceAccess(
      state,
      selector,
      () =>
        !desktopKnowledgeSignal.aborted &&
        active === lifetime &&
        !active.signal.aborted &&
        current() &&
        (!event || trusted(event)),
      ctx
    )
  }
  ipcMain.handle('loupist:programWorkspaces', async (event) => {
    const valid = () => current() && trusted(event)
    const workspaces = await storage.programWorkspaces(valid)
    const visible: string[] = []
    for (const workspace of workspaces) {
      const owner = await programOwner(`id:${workspace}`, event).catch(() => null)
      if (owner?.current()) {
        visible.push(workspace)
      }
    }
    requireThat(valid(), 'denied')
    return visible
  })
  ipcMain.handle('loupist:programs', async (event, input) => {
    const draft = ProgramParams.safeParse(input)
    if (draft.success) {
      const owner = await programOwner(draft.data.selector, event)
      return programs.request(owner, draft.data)
    }
    const request = DesktopProgramControl.parse(input)
    const owner = await programOwner(request.selector, event)
    return programs.control(owner, request, focused)
  })

  function reset() {
    lifetime.abort()
    const close = programs.close()
    retiring.add(close)
    void close.then(
      () => retiring.delete(close),
      () => {}
    )
    programs = createPrograms()

    lifetime = new AbortController()
  }
  desktopKnowledgeSignal.addEventListener('abort', reset, { once: true })
  return {
    reset,
    async request(req: ProgramRequest, ctx: RpcContext) {
      const owner = await programOwner(req.selector, undefined, ctx)
      return programs.request(owner, req)
    },
    async retire() {
      desktopKnowledgeSignal.removeEventListener('abort', reset)
      ipcMain.removeHandler('loupist:programs')
      ipcMain.removeHandler('loupist:programWorkspaces')
      await Promise.all(retiring)
    }
  }
}
