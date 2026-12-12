import { ipcRenderer } from 'electron'
import type { SavedReply } from '../../shared/portfolio/saved'
import type { DesktopPortfolio, PortfolioReply } from '../../shared/portfolio/desktop'

export const portfolioApi: DesktopPortfolio = {
  prepareKnowledge: (target, attempt) =>
    ipcRenderer.invoke('portfolio:prepareKnowledge', target, attempt),
  setupKnowledge: async (grantId, proposal) =>
    (await ipcRenderer.invoke('portfolio:setupKnowledge', grantId, proposal)) ?? 'unavailable',
  async saved(command, attempt) {
    const result: SavedReply | null = await ipcRenderer.invoke('portfolio:saved', command, attempt)
    if (!result) {
      return null
    }
    const valid = await ipcRenderer.invoke(
      'portfolio:verifySaved',
      result.view.scope.grantId,
      result.delivery
    )
    return valid === true ? result : null
  },
  async request(command, attempt) {
    const result: PortfolioReply | null = await ipcRenderer.invoke(
      'portfolio:paper',
      command,
      attempt
    )
    if (!result) {
      return null
    }
    // Recheck ownership after transit, before any private rows cross into the renderer.
    const { scope, head } = result.view
    const current = await ipcRenderer.invoke(
      'portfolio:verifyDelivery',
      scope.grantId,
      head?.revision ?? 0
    )
    return current === true ? result : null
  },
  cancelPending: (attempt) => ipcRenderer.invoke('portfolio:cancelPending', attempt),
  onRevoked(listener) {
    const receive = (_event: Electron.IpcRendererEvent, grantId: string, attempt?: string) =>
      listener(grantId, attempt)
    ipcRenderer.on('portfolio:revoked', receive)
    return () => ipcRenderer.removeListener('portfolio:revoked', receive)
  },
  knowledgeViews: (scope) => ipcRenderer.invoke('portfolio:knowledgeViews', scope),
  async knowledgeSettings(id, command) {
    const result = await ipcRenderer.invoke('portfolio:knowledgeSettings', id, command)
    return result && (await ipcRenderer.invoke('portfolio:verifySettings', id)) === true
      ? result
      : null
  }
}
