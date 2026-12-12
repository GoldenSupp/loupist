import { ipcRenderer } from 'electron'
import type { WorldEditor } from '../../shared/world-editor'

export const worldEditor: WorldEditor = (request) =>
  ipcRenderer.invoke('worldEditor:request', request)

export function onWorldEditorInvalidated(listener: (paneTabId: string) => void) {
  function receive(_event: Electron.IpcRendererEvent, paneTabId: string) {
    listener(paneTabId)
  }
  ipcRenderer.on('worldEditor:invalidate', receive)
  return () => {
    ipcRenderer.removeListener('worldEditor:invalidate', receive)
  }
}
