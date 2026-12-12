import { ipcRenderer } from 'electron'
import { createNonSecureContextUuid } from '../../shared/identifiers/non-secure-context-uuid'
import type { LocalNotesApi, NotesDelivery } from '../../shared/loupist-obsidian'

let pending: { attempt: string; requestId: string } | undefined

function invalidate(attempt: string) {
  if (pending?.attempt === attempt) {
    pending = undefined
  }
}

export const localNotesApi: LocalNotesApi = {
  async request(command) {
    const { attempt, action } = command
    const ticket = { attempt, requestId: createNonSecureContextUuid() }
    if (action === 'close') {
      invalidate(attempt)
      await ipcRenderer.invoke('obsidian:local', { ...command, ...ticket })
      return null
    }
    pending = ticket
    try {
      const delivery: NotesDelivery | null = await ipcRenderer.invoke('obsidian:local', {
        ...command,
        ...ticket
      })
      if (!delivery || pending !== ticket) {
        return null
      }
      const { deliveryId, requestId, ...result } = delivery
      if (requestId !== ticket.requestId || !deliveryId) {
        return null
      }
      let grant: string
      if (action === 'open' && result.kind === 'ready') {
        grant = result.grant
      } else if (action !== 'open' && action === result.kind) {
        grant = command.grant
      } else {
        return null
      }
      // Keep even the folder label in preload until main rechecks this exact delivery.
      const proof: unknown = await ipcRenderer.invoke('obsidian:local', {
        action: 'verifyDelivery',
        attempt,
        grant,
        requestId,
        deliveryId
      })
      return pending === ticket && proof === deliveryId ? result : null
    } catch {
      return null
    } finally {
      if (pending === ticket) {
        pending = undefined
      }
    }
  },
  onEnd(listener) {
    const notify = (_event: Electron.IpcRendererEvent, attempt: string) => {
      invalidate(attempt)
      listener(attempt)
    }
    ipcRenderer.on('obsidian:ended', notify)
    return () => ipcRenderer.off('obsidian:ended', notify)
  }
}
