import { useEffect, useState } from 'react'
import type { RegisteredViews } from '../../../../shared/portfolio/knowledge-settings'
import { ownerKey, type Configuration, type InvestmentScope } from './investment-state'

const refreshers = new Set<(key: string) => void>()

export function refreshViews(scope: InvestmentScope) {
  for (const refresh of refreshers) {
    refresh(ownerKey(scope))
  }
}

export function useRegisteredViews(scope: InvestmentScope) {
  const { viewer, host, kind, owner } = scope
  const key = ownerKey(scope)
  const [result, setResult] = useState<{ key: string; views: RegisteredViews | null }>()
  useEffect(() => {
    const read = window.api?.portfolio?.knowledgeViews
    if (host !== 'local' || !read) {
      return
    }
    let latest: symbol | undefined
    function refresh(changed: string) {
      if (changed !== key || !read) {
        return
      }
      const request = Symbol()
      latest = request
      void read({ viewer, kind, owner })
        .catch(() => null)
        .then((views) => {
          if (request === latest) {
            setResult({ key, views })
          }
        })
    }
    const focus = () => refresh(key)
    refreshers.add(refresh)
    window.addEventListener('focus', focus)
    focus()
    return () => {
      latest = undefined
      refreshers.delete(refresh)
      window.removeEventListener('focus', focus)
    }
  }, [viewer, host, owner, kind, key])
  return result?.key === key ? result.views : undefined
}

// Local criteria remain private to this window. A registered view does not imply any criteria.
export function activeViews(
  local?: Configuration,
  saved?: RegisteredViews | null
): Configuration | undefined {
  if (!saved || saved.mode === 'blank') {
    return local
  }
  const choice = (view: 'custom' | 'world' | 'lens') => ({
    enabled: saved[view],
    text: saved[view] && local?.[view].enabled ? local[view].text : ''
  })
  return {
    world: choice('world'),
    lens: choice('lens'),
    custom: choice('custom'),
    customName: saved.custom && local?.custom.enabled ? local.customName : ''
  }
}
