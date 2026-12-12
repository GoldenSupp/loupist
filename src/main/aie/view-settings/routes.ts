import type { BrowserWindow } from 'electron'
import type { PortfolioTarget } from '../../../shared/portfolio/desktop'
import type { openSettings } from './host'

export type SettingsRoute = {
  target: PortfolioTarget
  id: string
  used: boolean
  signal: AbortSignal
  current(): boolean
  close(): void
  settings?: ReturnType<typeof openSettings>
}
export function settingsRoutes(
  { store, runtime, account }: Parameters<typeof openSettings>[0],
  current: () => SettingsRoute | null
) {
  return {
    async knowledgeViews(scope: unknown) {
      try {
        const { listViews } = await import('./host')
        return await listViews({ store, runtime, account }, scope)
      } catch {
        return null
      }
    },
    verifySettings(id: unknown) {
      try {
        const route = current()
        if (!route || route.id !== id || !route.settings || route.used) {
          return false
        }
        route.settings.check()
        return true
      } catch {
        return false
      }
    },
    async knowledgeSettings(id: unknown, command: unknown, window: BrowserWindow) {
      const route = current()
      if (!route || route.id !== id || route.used) {
        return null
      }
      try {
        const { openSettings } = await import('./host')
        if (current() !== route || route.used || !route.current()) {
          return null
        }
        route.settings ??= openSettings({ store, runtime, account }, route, window)
        const result = await route.settings.run(command)
        return current() === route && !route.used && route.current() ? result : null
      } catch {
        route.close()
        return null
      }
    }
  }
}
