import { dialog, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { Store } from '../../persistence/loading-store/store'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import { assignFolderProject } from '../../persistence/restoring-sessions/folder-project-assignment'
import { mainI18n } from '../../i18n/main-i18n'
import { getTrustedUIRendererWindow, isTrustedUIRendererMainFrame } from '../ui'
import { projectOwnerSource } from '../../aie/portfolio/project-owner-source'
import {
  folderBinding,
  folderProject,
  hasFolderMembership,
  localViewer
} from '../../aie/portfolio/local-folder-project'

const selection = lazyZodSchema(() => {
  const id = z.string().min(1).max(2048)
  return z.strictObject({ projectGroupId: id, projectId: id, setupId: id })
})
const pending = new WeakSet<Store>()

export async function createProjectFolder(
  window: BrowserWindow,
  store: Store,
  runtime: Pick<OrcaRuntimeService, 'createFolderWorkspace'>,
  event: IpcMainInvokeEvent,
  input: unknown
): Promise<'created' | 'cancelled' | 'unavailable'> {
  const request = selection.safeParse(input)
  const source = projectOwnerSource(runtime)
  if (!request.success || !source || source.store !== store || pending.has(store)) {
    return 'unavailable'
  }
  const { projectGroupId, projectId, setupId } = request.data
  const { sender, senderFrame } = event
  const lifetime = new AbortController()
  const cancel = () => lifetime.abort()
  const trusted = () =>
    !lifetime.signal.aborted &&
    !window.isDestroyed() &&
    source === projectOwnerSource(runtime) &&
    window === getTrustedUIRendererWindow() &&
    window.webContents === sender &&
    senderFrame === sender.mainFrame &&
    isTrustedUIRendererMainFrame({ sender, senderFrame })
  if (!trusted()) {
    return 'unavailable'
  }
  pending.add(store)
  sender.once('did-start-navigation', cancel)
  sender.once('render-process-gone', cancel)
  sender.once('destroyed', cancel)
  try {
    const viewer = localViewer(source.account.getAuthStatus())
    if (!viewer) {
      return 'unavailable'
    }
    const member = folderProject(store, projectGroupId, projectId, viewer)
    if (!member || setupId !== member.setupId) {
      return 'unavailable'
    }
    const current = () => {
      if (!trusted() || localViewer(source.account.getAuthStatus()) !== viewer) {
        return false
      }
      const next = folderProject(store, projectGroupId, projectId, viewer)
      return (
        next?.identity === member.identity &&
        next.name === member.name &&
        next.groupName === member.groupName
      )
    }
    const ko = mainI18n.language === 'ko'
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      buttons: ko ? ['취소', '작업 공간 만들기'] : ['Cancel', 'Create workspace'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      signal: lifetime.signal,
      message: ko
        ? '이 프로젝트에 새 로컬 작업 공간을 연결할까요?'
        : 'Link a new local workspace to this project?',
      detail: [
        member.groupName,
        member.name,
        member.path,
        '',
        ko
          ? '이 작업 공간에서 새로 시작하는 내 채팅만 비공개 투자 기능을 요청할 수 있습니다. 각 기능의 권한은 별도로 확인합니다.'
          : 'New chats you start here can request private investing features. Each feature still requires its own permission.'
      ].join('\n')
    })
    if (response !== 1) {
      return 'cancelled'
    }
    if (!current()) {
      return 'unavailable'
    }
    let issued: string | undefined
    const args = {
      projectGroupId,
      name: member.name,
      folderPath: member.path,
      connectionId: null,
      rendererOwnsSetup: true,
      setupDecision: 'skip' as const,
      creatorProvenance: { kind: 'host' as const },
      [assignFolderProject]: (folder: FolderWorkspace) => {
        if (
          issued ||
          !current() ||
          folder.projectGroupId !== projectGroupId ||
          folder.connectionId != null ||
          folder.folderPath !== member.path ||
          folder.creatorProvenance?.kind !== 'host' ||
          folder.projectId ||
          store.getFolderWorkspace(folder.id)
        ) {
          throw new Error('Project selection expired')
        }
        issued = folder.id
        return { projectId, localProjectBinding: folderBinding(folder, member.identity) }
      }
    }
    const { folderWorkspace } = await runtime.createFolderWorkspace(args)
    if (!issued || issued !== folderWorkspace.id) {
      return 'unavailable'
    }
    await store.flushPendingOrThrowAsync()
    const saved = store.getFolderWorkspace(issued)
    return current() &&
      saved &&
      saved.projectId === projectId &&
      hasFolderMembership(store, saved, viewer)
      ? 'created'
      : 'unavailable'
  } catch {
    return 'unavailable'
  } finally {
    cancel()
    pending.delete(store)
    sender.off('did-start-navigation', cancel)
    sender.off('render-process-gone', cancel)
    sender.off('destroyed', cancel)
  }
}
