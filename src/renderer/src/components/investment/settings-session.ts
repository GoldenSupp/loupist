import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store'
import { subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import type { KnowledgeFields } from '../../../../shared/portfolio/desktop'
import type { SettingsCommand } from '../../../../shared/portfolio/knowledge-settings'
import type { InvestmentModel } from './investment-context'
import { splitTarget, type PaperPane } from './paper-session'
import { inPortfolioSplit } from './ConversationHolding'

export async function openSetup(
  model: InvestmentModel,
  { api, paneTabId }: PaperPane,
  sessionId: string,
  lifetime: AbortController
) {
  const target = splitTarget(model, paneTabId, sessionId)
  if (!target) {
    return null
  }
  const { signal } = lifetime
  const binding = { ...target, signal, current: { ...target, host: 'local' as const } }
  const valid = () =>
    !signal.aborted && !document.hidden && inPortfolioSplit(model, binding, sessionId, 'setup')
  const attempt = createNonSecureContextUuid()
  let id: string | null = null
  let preparing = false
  const cleanups: (() => void)[] = []
  function release(grantId: string) {
    void api.request({ action: 'close', grantId }).catch(() => {})
  }
  function stop() {
    lifetime.abort()
  }
  function check() {
    if (!valid()) {
      stop()
    }
  }
  const stopped = new Promise<null>((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        for (const cleanup of cleanups.splice(0)) {
          cleanup()
        }
        if (id) {
          release(id)
        } else if (preparing) {
          void api.cancelPending(attempt).catch(() => {})
        }
        resolve(null)
      },
      { once: true }
    )
  })
  try {
    if (!valid()) {
      return null
    }
    document.addEventListener('visibilitychange', check, { signal })
    window.addEventListener('pagehide', stop, { signal })
    cleanups.push(useAppStore.subscribe(check))
    cleanups.push(subscribeToBotChanges(check))
    cleanups.push(subscribeToBotGroupChanges(check))
    cleanups.push(
      api.onRevoked((grant, opening) => {
        if (grant === id || (!id && opening === attempt)) {
          stop()
        }
      })
    )
    preparing = true
    const prepared = api.prepareKnowledge(target, attempt).then((grant) => {
      if (grant && signal.aborted) {
        release(grant)
        return null
      }
      return grant
    })
    id = await Promise.race([prepared, stopped])
    preparing = false
    if (!id || !valid()) {
      return null
    }
    const grant = id
    return {
      async settings(command: SettingsCommand) {
        if (!api.knowledgeSettings || !valid()) {
          return null
        }
        const result = await Promise.race([api.knowledgeSettings(grant, command), stopped])
        return valid() ? result : null
      },
      async fields(fields: KnowledgeFields) {
        if (!valid()) {
          return null
        }
        const result = await Promise.race([api.setupKnowledge(grant, fields), stopped])
        return valid() ? result : null
      }
    }
  } catch {
    stop()
    return null
  }
}
