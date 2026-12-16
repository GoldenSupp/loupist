import { useEffectEvent, useEffect, useMemo, useRef, useState } from 'react'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { cn } from '@/lib/class-names'
import { Button } from '../ui/button'
import { useInvestment, type Context } from './investment-context'
import { viewLabels } from './investment-labels'
import { useSidebarTreePrefs } from './investment-view-prefs'
import { resolveWatchDisplay, watchListingLabel } from './watch-display'
import { formatWatchQuote } from './watch-quote-format'
import {
  isEmptyChartObjectId,
  parseInvestmentEntityId,
  type WorkspaceObjectRef
} from './workspace-object-ref'
import {
  buildWorkspaceTreeRows,
  type WorkspaceTreeChartDelta,
  type WorkspaceTreeChartItem
} from './workspace-object-tree-rows'
import { WorkspaceObjectTreeHeader } from './WorkspaceObjectTreeHeader'
import { WorkspaceObjectTreeRow } from './WorkspaceObjectTreeRow'
import {
  useWorkspaceTreeResize,
  WorkspaceObjectTreeResizeHandle
} from './WorkspaceObjectTreeResizeHandle'
import { openWorkspaceAutomations } from '../automations/open-workspace-automations'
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
  const { active, sessions, assets, workspace } = model
  const labels = viewLabels(t)
  const treeRef = useRef<HTMLDivElement>(null)
  const [treeOpen, setTreeOpen] = useState(true)
  const [treePrefs, setTreePrefs] = useSidebarTreePrefs()
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    sessions: true,
    charts: true,
    knowledge: true
  })

  const count = useWorkspaceAutomationCount(scope)
  const automationsActive = useAppStore((s) => s.activeView === 'automations')
  const { containerRef, isResizing, startResize, normalizedSaved } = useWorkspaceTreeResize({
    treeOpen,
    savedHeight: treePrefs.treeHeight,
    onChangeHeight: (treeHeight) => setTreePrefs({ treeHeight })
  })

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
  const [lensState, setLensState] = useState<{ workspace: string; count: number }>()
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
    let ticket = 0
    const refresh = () => {
      ticket += 1
      const sequence = ticket
      void loupistApi
        .lens?.({ selector: `id:${workspaceId}`, lens: { action: 'status' } })
        .catch(() => undefined)
        .then((result) => {
          if (mounted && sequence === ticket) {
            setLensState(
              result &&
                typeof result === 'object' &&
                'pages' in result &&
                typeof result.pages === 'number'
                ? { workspace: workspaceId, count: result.pages }
                : undefined
            )
          }
        })
      void loupistApi
        .worldQuery({
          selector: `id:${workspaceId}`,
          mode: 'neighborhood',
          limit: 1,
          requestId: createNonSecureContextUuid()
        })
        .then((page) => {
          if (mounted && sequence === ticket) {
            setKnowledgeEntityState({ workspace: workspaceId, count: page.entityCount })
          }
        })
        .catch(() => {
          if (mounted && sequence === ticket) {
            setKnowledgeEntityState(undefined)
          }
        })
    }
    refresh()
    const stop = loupistApi.subscribe((notice) => {
      if (
        notice.workspace === workspaceId &&
        notice.domain === 'knowledge' &&
        !notice.chatKnowledge
      ) {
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
      return result.scopeKey
    }
    function restore() {
      setRecover(undefined)
      void load(true).catch(() => {
        if (mounted) {
          setRecover(() => restore)
        }
      })
    }
    const owner = load().catch(() => undefined)
    const stop = api.onChartChanged(
      ({ workspace: id, scopeKey, objectRef, reveal, templateVersion }) => {
        if (id !== workspaceId || templateVersion !== undefined) {
          return
        }
        void owner.then((key) => {
          if (!mounted || key !== scopeKey) {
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
      }
    )
    return () => {
      mounted = false
      stop()
    }
  }, [scope.workspace, scope.instance, scope.host, scope.kind, scope.chartDirectory])

  const activeChartObjectId =
    active?.contentType === 'investment'
      ? (() => {
          const parsed = parseInvestmentEntityId(active.entityId)
          return parsed?.ref.kind === 'chart' ? parsed.ref.objectId : null
        })()
      : null

  const chartItems = useMemo((): WorkspaceTreeChartItem[] => {
    const labelsBySymbol = new Map<string, string>()
    const deltaBySymbol = new Map<string, WorkspaceTreeChartDelta>()
    const orderedSymbols: string[] = []
    const pushSymbol = (sym: string, label?: string, delta?: WorkspaceTreeChartDelta): void => {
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
      if (delta) {
        deltaBySymbol.set(clean, delta)
      }
    }

    for (const sym of [...saved, ...(workspace.openChartSymbols ?? [])]) {
      if ((sym === 'LUMA' || sym === 'LUMA-replay') && activeChartObjectId !== sym) {
        continue
      }
      pushSymbol(sym)
    }
    const watchQuotesById =
      watch && typeof watch === 'object'
        ? new Map(watch.entries.map((entry) => [entry.id, entry.quote]))
        : undefined
    const entries = watch && typeof watch === 'object' ? watch.entries : assets
    for (const entry of entries) {
      const display = resolveWatchDisplay(entry.asset, locale, entry.id)
      if (!display.chartSymbol) {
        continue
      }
      const itemLabel = watchListingLabel(display)
      const formattedQuote = formatWatchQuote(watchQuotesById?.get(entry.id), locale)
      const liveDelta: WorkspaceTreeChartDelta | undefined =
        formattedQuote?.deltaText && formattedQuote.direction
          ? {
              text: formattedQuote.deltaText,
              positive: formattedQuote.direction !== 'down',
              ...(formattedQuote.direction === 'flat' ? { flat: true } : {})
            }
          : undefined
      pushSymbol(display.chartSymbol, itemLabel, liveDelta)
    }
    return orderedSymbols.map((symbol) => ({
      symbol,
      label: labelsBySymbol.get(symbol) ?? symbol,
      ...(deltaBySymbol.has(symbol) ? { delta: deltaBySymbol.get(symbol) } : {})
    }))
  }, [activeChartObjectId, assets, locale, saved, watch, workspace.openChartSymbols])

  const rows = buildWorkspaceTreeRows({
    t,
    scope,
    lensCount:
      scope.host === 'local' && lensState?.workspace === scope.workspace
        ? lensState.count
        : undefined,
    active: automationsActive ? null : active,
    sessions,
    chartItems,
    assetCount: watch && typeof watch === 'object' ? watch.entries.length : assets.length,
    knowledgeEntityCount:
      scope.host === 'local' && knowledgeEntityState?.workspace === scope.workspace
        ? knowledgeEntityState.count
        : undefined,
    automationsCount: count,
    automationsActive,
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
      openWorkspaceAutomations()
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
      ref={containerRef}
      aria-label={t('investment.inThisWorkspace', 'In this workspace')}
      data-workspace-object-tree=""
      className="relative flex shrink-0 flex-col border-t border-worktree-sidebar-section-divider px-2 py-2 text-worktree-sidebar-foreground"
    >
      {treeOpen ? (
        <WorkspaceObjectTreeResizeHandle
          containerRef={containerRef}
          savedHeight={normalizedSaved}
          isResizing={isResizing}
          onStartResize={startResize}
          onChangeHeight={(treeHeight) => setTreePrefs({ treeHeight })}
        />
      ) : null}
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
          className={cn(
            'scrollbar-sleek worktree-sidebar-scrollbar space-y-0.5 overflow-y-auto',
            normalizedSaved !== null || isResizing ? 'min-h-0 flex-1' : 'max-h-[34vh]'
          )}
          onKeyDown={handleTreeKeyDown}
        >
          {rows.map((row, index) => (
            <WorkspaceObjectTreeRow
              key={row.id}
              row={row}
              defaultTabStop={index === 0 && !rows.some((item) => item.selected)}
            />
          ))}
        </div>
      ) : null}
    </nav>
  )
}
