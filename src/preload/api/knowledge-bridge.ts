import { ipcRenderer } from 'electron'
import type { WorkspaceApi, Notice } from '../../shared/loupist/bridge'
export const workspaceApi: WorkspaceApi = {
  programWorkspaces: () => ipcRenderer.invoke('loupist:programWorkspaces'),
  programs: (input) => ipcRenderer.invoke('loupist:programs', input),
  portfolio: (input) => ipcRenderer.invoke('loupist:portfolio', input),
  knowledge: (input) => ipcRenderer.invoke('loupist:knowledge', input),
  control: (input) => ipcRenderer.invoke('loupist:control', input),
  subscribe(listener) {
    const notify = (_event: Electron.IpcRendererEvent, notice: Notice) => listener(notice)
    ipcRenderer.on('loupist:changed', notify)
    return () => ipcRenderer.off('loupist:changed', notify)
  }
}
