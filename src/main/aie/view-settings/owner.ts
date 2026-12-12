import type { Store } from '../../persistence/loading-store/store'
import type { ViewSelector } from '../../../shared/portfolio/knowledge-settings'

export function settingsOwner(store: Store, scope: ViewSelector, sessionId?: string) {
  const { kind } = scope
  const rows =
    kind === 'project'
      ? store.getProjects().filter((p) => JSON.stringify(['project', p.id]) === scope.owner)
      : store
          .getBots()
          .filter(
            (b) =>
              b.id === scope.owner &&
              b.hostId === 'local' &&
              !b.projectId &&
              !b.shareViewer &&
              (!sessionId || b.chatSessionId === sessionId)
          )
  return rows.length === 1 ? rows[0] : undefined
}
