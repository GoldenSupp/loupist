import { ipcRenderer } from 'electron'
import type { WorldProcessingIPC } from '../../shared/world-processing-ipc'

export const worldProcessing: WorldProcessingIPC = (request) =>
  ipcRenderer.invoke('worldProcessing:request', request)
