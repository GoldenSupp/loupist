import { useCallback, useEffect, useState } from 'react'

const VIEW_PREFS_EVENT = 'loupist:investment-view-prefs'

export type WatchlistViewPrefs = {
  showTicker: boolean
  showExchange: boolean
  showCurrency: boolean
  showFigi: boolean
  showNotes: boolean
  density: 'comfortable' | 'compact'
  sortBy: 'added' | 'name' | 'symbol'
}

export type PortfolioViewPrefs = {
  showSource: boolean
  showCurrency: boolean
  showDetails: boolean
  mode: 'live' | 'paper'
}

export type KnowledgeViewPrefs = {
  viewMode: 'cards' | 'graph'
  showDates: boolean
  showRevisions: boolean
}

export type SidebarTreePrefs = {
  hideSessions: boolean
  hideCharts: boolean
  hideAutomations: boolean
}

export type ChartPresetPrefs = {
  savedStudies: string[] | null
}

export type KnowledgeSourcePreset = 'obsidian' | 'neo4j' | 'rag' | 'mcp'

export type ConnectedKnowledgeSource = {
  id: string
  preset: KnowledgeSourcePreset
  name: string
  location: string
  status: 'configured' | 'draft'
}

export const WATCHLIST_PREFS_KEY = 'loupist:prefs:watchlist:v1'
export const PORTFOLIO_PREFS_KEY = 'loupist:prefs:portfolio:v1'
export const KNOWLEDGE_PREFS_KEY = 'loupist:prefs:knowledge:v1'
export const SIDEBAR_TREE_PREFS_KEY = 'loupist:prefs:sidebar-tree:v1'
export const CHART_PRESETS_KEY = 'loupist:prefs:chart-presets:v1'
export const KNOWLEDGE_SOURCES_KEY = 'loupist:prefs:knowledge-sources:v1'

export const DEFAULT_WATCHLIST_PREFS: WatchlistViewPrefs = {
  showTicker: true,
  showExchange: true,
  showCurrency: false,
  showFigi: false,
  showNotes: false,
  density: 'comfortable',
  sortBy: 'added'
}

export const DEFAULT_PORTFOLIO_PREFS: PortfolioViewPrefs = {
  showSource: false,
  showCurrency: false,
  showDetails: false,
  mode: 'live'
}

export const DEFAULT_KNOWLEDGE_PREFS: KnowledgeViewPrefs = {
  viewMode: 'cards',
  showDates: false,
  showRevisions: false
}

export const DEFAULT_SIDEBAR_TREE_PREFS: SidebarTreePrefs = {
  hideSessions: false,
  hideCharts: false,
  hideAutomations: false
}

export const DEFAULT_CHART_PRESET_PREFS: ChartPresetPrefs = {
  savedStudies: null
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isKnowledgeSourcePreset(value: unknown): value is KnowledgeSourcePreset {
  return value === 'obsidian' || value === 'neo4j' || value === 'rag' || value === 'mcp'
}

function isConnectedKnowledgeSource(value: unknown): value is ConnectedKnowledgeSource {
  if (!isPlainRecord(value)) {
    return false
  }
  return (
    typeof value.id === 'string' &&
    isKnowledgeSourcePreset(value.preset) &&
    typeof value.name === 'string' &&
    typeof value.location === 'string' &&
    (value.status === 'configured' || value.status === 'draft')
  )
}

function mergeWithDefaults<T extends Record<string, unknown>>(defaults: T, parsed: unknown): T {
  if (!isPlainRecord(parsed)) {
    return defaults
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: result starts as defaults (T) and only overwrites keys that exist in defaults with runtime-validated matching types.
  const merged = { ...defaults } as Record<string, unknown>
  for (const key of Object.keys(defaults)) {
    if (Object.hasOwn(parsed, key) && parsed[key] !== undefined) {
      merged[key] = parsed[key]
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every key matches defaults shape of T above.
  return merged as T
}

function readStoredObject<T extends Record<string, unknown>>(storageKey: string, defaults: T): T {
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) {
      return defaults
    }
    const parsed: unknown = JSON.parse(raw)
    return mergeWithDefaults(defaults, parsed)
  } catch {
    return defaults
  }
}

function readStoredSources(): ConnectedKnowledgeSource[] {
  try {
    const raw = window.localStorage.getItem(KNOWLEDGE_SOURCES_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isConnectedKnowledgeSource) : []
  } catch {
    return []
  }
}

function writeStoredValue(storageKey: string, next: unknown): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next))
    window.dispatchEvent(new CustomEvent(VIEW_PREFS_EVENT, { detail: { storageKey } }))
  } catch {
    // Ignore storage quota or disabled storage errors.
  }
}

function isDifferentStorageEvent(event: Event, storageKey: string): boolean {
  if (!(event instanceof CustomEvent) || !isPlainRecord(event.detail)) {
    return false
  }
  return typeof event.detail.storageKey === 'string' && event.detail.storageKey !== storageKey
}

/** Persistent view preferences synchronized across split panes via localStorage events. */
export function useInvestmentViewPrefs<T extends Record<string, unknown>>(
  storageKey: string,
  defaults: T
): readonly [T, (patch: Partial<T>) => void] {
  const [value, setValue] = useState<T>(() => readStoredObject(storageKey, defaults))

  useEffect(() => {
    const sync = (event: Event): void => {
      if (isDifferentStorageEvent(event, storageKey)) {
        return
      }
      setValue(readStoredObject(storageKey, defaults))
    }
    window.addEventListener(VIEW_PREFS_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(VIEW_PREFS_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [defaults, storageKey])

  const update = useCallback(
    (patch: Partial<T>) => {
      const current = readStoredObject(storageKey, defaults)
      const next = mergeWithDefaults(current, patch)
      setValue(next)
      writeStoredValue(storageKey, next)
    },
    [defaults, storageKey]
  )

  return [value, update] as const
}

/** Persistent configured Knowledge Hub external sources synchronized across split panes. */
export function useConnectedKnowledgeSources(): readonly [
  ConnectedKnowledgeSource[],
  (next: ConnectedKnowledgeSource[]) => void
] {
  const [sources, setSourcesState] = useState<ConnectedKnowledgeSource[]>(readStoredSources)

  useEffect(() => {
    const sync = (event: Event): void => {
      if (isDifferentStorageEvent(event, KNOWLEDGE_SOURCES_KEY)) {
        return
      }
      setSourcesState(readStoredSources())
    }
    window.addEventListener(VIEW_PREFS_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(VIEW_PREFS_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const update = useCallback((next: ConnectedKnowledgeSource[]) => {
    setSourcesState(next)
    writeStoredValue(KNOWLEDGE_SOURCES_KEY, next)
  }, [])

  return [sources, update] as const
}
