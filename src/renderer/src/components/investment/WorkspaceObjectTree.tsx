import { useEffectEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Columns2 } from 'lucide-react'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { cn } from '@/lib/class-names'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useInvestment, type Context } from './investment-context'
import { viewLabels } from './investment-labels'
import {
  DEFAULT_SIDEBAR_TREE_PREFS,
  SIDEBAR_TREE_PREFS_KEY,
  useInvestmentViewPrefs
} from './investment-view-prefs'
import { SAMPLE_SERIES_META } from './sample-research-data'
import { resolveWatchDisplay } from './watch-display'
import {
  isEmptyChartObjectId,
  parseInvestmentEntityId,
  type WorkspaceObjectRef
} from './workspace-object-ref'
import { buildWorkspaceTreeRows, type WorkspaceTreeChartItem } from './workspace-object-tree-rows'
import { WorkspaceObjectTreeHeader } from './WorkspaceObjectTreeHeader'
import { useWorkspaceAutomationCount } from '../automations/workspace-automation-scope'
import { useProjectWatch } from './use-project-watch'

export function WorkspaceObjectTree({
  scope,
  onOpen
}: {
  scope: Context
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const model = useInvestment(scope)
  const watch = useProjectWatch(scope)
  const { current, active, sessions, assets, workspace } = model
  const labels = viewLabels(t)
  const treeRef = useRef<HTMLDivElement>(null)
  const [treeOpen, setTreeOpen] = useState(true)
  const [treePrefs, setTreePrefs] = useInvestmentViewPrefs(
    SIDEBAR_TREE_PREFS_KEY,
    DEFAULT_SIDEBAR_TREE_PREFS
  )
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    sessions: true,
    charts: true,
    knowledge: false
  })

  const count = useWorkspaceAutomationCount(scope)
  const automationsActive = useAppStore((s) => s.activeView === 'automations')
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const sampleEnabled = workspace.sampleEnabled === true

  const toggleSection = (key: string): void => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const openRef = (ref: WorkspaceObjectRef, beside = false): void => {
    onOpen()
    model.openObject(ref, beside ? 'open-beside' : 'focus', { kind: 'user' })
  }

  const revealChart = useEffectEvent(model.openObject)
  const [recover, setRecover] = useState<() => void>()
  const [saved, setSaved] = useState<string[]>([])
  const [knowledgeEntityState, setKnowledgeEntityState] = useState<
    { workspace: string; count: number } | undefined
  >(undefined)
  useEffect(() => {
    const loupistApi = scope.host === 'local' ? window.api?.loupist : undefined
    if (!loupistApi) {
      return
    }
    const workspaceId = scope.workspace
    let mounted = true
    const refresh = () => {
      void loupistApi
        .worldQuery({
          selector: `id:${workspaceId}`,
          mode: 'neighborhood',
          limit: 1,
          requestId: createNonSecureContextUuid()
        })
        .then((page) => {
          if (mounted) {
            setKnowledgeEntityState({ workspace: workspaceId, count: page.entityCount })
          }
        })
        .catch(() => {
          if (mounted) {
            setKnowledgeEntityState(undefined)
          }
        })
    }
    refresh()
    const stop = loupistApi.subscribe((notice) => {
      if (notice.workspace === workspaceId && notice.domain === 'knowledge') {
        refresh()
      }
    })
    return () => {
      mounted = false
      stop()
    }
  }, [scope.host, scope.workspace])
  useEffect(() => {
    if (scope.host !== 'local' || scope.kind !== 'project' || !window.api?.assets) {
      return
    }
    const api = window.api.assets
    setRecover(undefined)
    setSaved([])
    const workspaceId = scope.workspace
    let mounted = true
    const load = async (recoverLegacy?: true) => {
      const result = await api.chart({
        selector: `id:${workspaceId}`,
        objectId: 'list',
        command: { action: 'list', recoverLegacy }
      })
      if (mounted) {
        setRecover(result.legacyAvailable ? () => restore : undefined)
        setSaved((prev) => [...new Set([...prev, ...result.objects])])
      }
    }
    function restore() {
      setRecover(undefined)
      void load(true).catch(() => {
        if (mounted) {
          setRecover(() => restore)
        }
      })
    }
    void load().catch(() => {})
    const stop = api.onChartChanged(({ workspace: id, objectRef, reveal }) => {
      if (id !== workspaceId) {
        return
      }
      setSaved((prev) => (prev.includes(objectRef.id) ? prev : [...prev, objectRef.id]))
      if (!reveal) {
        return
      }
      const state = useAppStore.getState()
      const sessionId = reveal.sessionId
      const sourceGroupId = sessionId
        ? state.unifiedTabsByWorktree[workspaceId]?.find((tab) => tab.entityId === sessionId)
            ?.groupId
        : state.activeGroupIdByWorktree[workspaceId]
      if (!sourceGroupId) {
        return
      }
      revealChart(
        { kind: 'chart', objectId: objectRef.id, revision: reveal.revision },
        'reveal',
        sessionId
          ? { kind: 'agent', sessionId, sourceGroupId }
          : { kind: 'local-cli', sourceGroupId }
      )
    })
    return () => {
      mounted = false
      stop()
    }
  }, [scope.workspace, scope.instance, scope.host, scope.kind])

  const activeChartObjectId =
    active?.contentType === 'investment'
      ? (() => {
          const parsed = parseInvestmentEntityId(active.entityId)
          return parsed?.ref.kind === 'chart' ? parsed.ref.objectId : null
        })()
      : null

  const chartItems = useMemo((): WorkspaceTreeChartItem[] => {
    const labelsBySymbol = new Map<string, string>()
    const orderedSymbols: string[] = []
    const pushSymbol = (sym: string, label?: string): void => {
      const clean = sym.trim()
      if (!clean || isEmptyChartObjectId(clean)) {
        return
      }
      if (!labelsBySymbol.has(clean)) {
        orderedSymbols.push(clean)
        labelsBySymbol.set(clean, label ?? clean)
      } else if (label && labelsBySymbol.get(clean) === clean) {
        labelsBySymbol.set(clean, label)
      }
    }

    for (const sym of [...saved, ...(workspace.openChartSymbols ?? [])]) {
      if (!sampleEnabled && sym === SAMPLE_SERIES_META.symbol && activeChartObjectId !== sym) {
        continue
      }
      pushSymbol(sym)
    }
    if (sampleEnabled) {
      pushSymbol(
        SAMPLE_SERIES_META.symbol,
        `${SAMPLE_SERIES_META.symbol} · ${SAMPLE_SERIES_META.market}`
      )
    }
    const entries = watch && typeof watch === 'object' ? watch.entries : assets
    for (const entry of entries) {
      const display = resolveWatchDisplay(entry.asset, locale)
      if (!display.chartSymbol) {
        continue
      }
      const itemLabel =
        display.ticker && display.primaryName !== display.ticker
          ? `${display.primaryName} · ${display.ticker}`
          : display.primaryName
      pushSymbol(display.chartSymbol, itemLabel)
    }
    return orderedSymbols.map((symbol) => ({
      symbol,
      label: labelsBySymbol.get(symbol) ?? symbol
    }))
  }, [activeChartObjectId, assets, locale, saved, sampleEnabled, watch, workspace.openChartSymbols])

  const rows = buildWorkspaceTreeRows({
    t,
    scope,
    current,
    active: automationsActive ? null : active,
    sessions,
    chartItems,
    assetCount: watch && typeof watch === 'object' ? watch.entries.length : assets.length,
    knowledgeEntityCount:
      knowledgeEntityState?.workspace === scope.workspace ? knowledgeEntityState.count : undefined,
    automationsCount: count,
    automationsActive,
    sampleEnabled,
    hiddenSections: treePrefs,
    expandedSections,
    toggleSection,
    openRef,
    openSession: (sessionId) => {
      onOpen()
      model.returnTo(sessionId)
    },
    openAutomations: () => {
      onOpen()
      openAutomationsPage()
      const state = useAppStore.getState()
      state.setAutomationsWorkspaceOnly(true)
      state.setPendingAutomationRunNavigation(null)
      state.setAutomationHostFilter({ kind: 'all' })
      state.setAutomationsPageLocationRequest({ page: 'list' })
    }
  })

  const handleTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const items = Array.from(
      treeRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []
    )
    const currentIndex =
      event.target instanceof HTMLElement
        ? items.indexOf(event.target.closest('[role="treeitem"]')!)
        : -1
    if (currentIndex === -1) {
      return
    }
    const row = rows[currentIndex]
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[Math.min(items.length - 1, currentIndex + 1)]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[Math.max(0, currentIndex - 1)]?.focus()
    } else if (event.key === 'ArrowRight' && row?.expandable && !row.expandable.expanded) {
      event.preventDefault()
      row.expandable.onToggle()
    } else if (event.key === 'ArrowLeft' && row?.expandable && row.expandable.expanded) {
      event.preventDefault()
      row.expandable.onToggle()
    }
  }

  return (
    <nav
      aria-label={t('investment.inThisWorkspace', 'In this workspace')}
      data-workspace-object-tree=""
      className="shrink-0 border-t border-worktree-sidebar-border px-2 py-2 text-worktree-sidebar-foreground"
    >
      <WorkspaceObjectTreeHeader
        scopeTitle={scope.title}
        setupLabel={labels.setup}
        treeOpen={treeOpen}
        onToggleTreeOpen={() => setTreeOpen((prev) => !prev)}
        treePrefs={treePrefs}
        setTreePrefs={setTreePrefs}
        onOpenRef={(ref) => openRef(ref)}
      />

      {treeOpen && recover && (
        <Button variant="ghost" size="xs" onClick={recover}>
          {t('investment.data.restoreCharts', 'Review charts from this path')}
        </Button>
      )}
      {treeOpen ? (
        <div
          ref={treeRef}
          role="tree"
          className="scrollbar-sleek worktree-sidebar-scrollbar max-h-[34vh] space-y-0.5 overflow-y-auto"
          onKeyDown={handleTreeKeyDown}
        >
          {rows.map((row) => {
            const Icon = row.icon
            const nested = row.id.includes(':')
            const sideLabel = t('investment.openBeside', 'Open {{view}} to the side', {
              view: row.label
            })
            return (
              <div
                key={row.id}
                role="treeitem"
                data-workspace-object-row={row.id}
                aria-selected={row.selected}
                aria-expanded={row.expandable ? row.expandable.expanded : undefined}
                tabIndex={row.selected ? 0 : -1}
                className={cn(
                  'group flex items-center rounded-md',
                  nested && 'pl-3',
                  row.selected
                    ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                    : 'hover:bg-worktree-sidebar-accent/60'
                )}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    row.onOpen()
                  }
                }}
              >
                {row.expandable ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={
                      row.expandable.expanded
                        ? t('investment.tree.collapse', 'Collapse')
                        : t('investment.tree.expand', 'Expand')
                    }
                    onClick={row.expandable.onToggle}
                    className="flex size-5 shrink-0 items-center justify-center rounded text-worktree-sidebar-foreground/60 hover:text-worktree-sidebar-foreground"
                  >
                    <ChevronRight
                      className={cn(
                        'size-3 transition-transform',
                        row.expandable.expanded && 'rotate-90'
                      )}
                    />
                  </button>
                ) : (
                  <span className="w-2 shrink-0" aria-hidden="true" />
                )}
                <button
                  type="button"
                  aria-current={row.selected ? 'page' : undefined}
                  onClick={row.onOpen}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs text-worktree-sidebar-foreground"
                >
                  <Icon className="size-3.5 shrink-0 text-worktree-sidebar-foreground/70" />
                  <span className="min-w-0 flex-1 truncate">{row.label}</span>
                  {row.delta ? (
                    <span
                      className={cn(
                        'shrink-0 font-mono text-2xs tabular-nums',
                        row.delta.positive ? 'text-status-success' : 'text-destructive'
                      )}
                    >
                      {row.delta.text}
                    </span>
                  ) : row.meta ? (
                    <span className="shrink-0 font-mono text-2xs tabular-nums text-worktree-sidebar-foreground/55">
                      {row.meta}
                    </span>
                  ) : null}
                </button>
                {row.onOpenBeside ? (
                  <span className="inline-flex opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost-muted-inset"
                          size="icon-sm"
                          aria-label={sideLabel}
                          onClick={row.onOpenBeside}
                        >
                          <Columns2 className="size-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={4}>
                        {sideLabel}
                      </TooltipContent>
                    </Tooltip>
                  </span>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </nav>
  )
}
