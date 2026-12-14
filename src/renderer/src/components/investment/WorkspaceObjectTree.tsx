import { useEffectEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronRight,
  Columns2,
  LineChart,
  ListChecks,
  Network,
  Plus,
  SlidersHorizontal,
  Wallet
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { cn } from '@/lib/class-names'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useInvestment, type Context } from './investment-context'
import { viewLabels } from './investment-labels'
import { SAMPLE_SERIES_META } from './sample-research-data'
import type { WorkspaceObjectRef } from './workspace-object-ref'
import { buildWorkspaceTreeRows } from './workspace-object-tree-rows'
import { useProjectWatch } from './use-project-watch'

export function WorkspaceObjectTree({
  scope,
  onOpen
}: {
  scope: Context
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const model = useInvestment(scope)
  const watch = useProjectWatch(scope)
  const { current, active, sessions, assets, workspace } = model
  const labels = viewLabels(t)
  const treeRef = useRef<HTMLDivElement>(null)
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    sessions: true,
    charts: true,
    knowledge: false
  })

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
  const [saved, setSaved] = useState<string[]>([])
  useEffect(() => {
    if (scope.host !== 'local' || scope.kind !== 'project' || !window.api?.assets) {
      return
    }
    const api = window.api.assets
    const workspace = scope.workspace
    let active = true
    void api
      .chart({ selector: `id:${workspace}`, objectId: 'LUMA', command: { action: 'list' } })
      .then(({ objects }) => {
        if (active) {
          setSaved((prev) => [...new Set([...prev, ...objects])])
        }
      })
      .catch(() => {})
    const stop = api.onChartChanged(({ workspace: id, objectRef, reveal }) => {
      if (id !== workspace) {
        return
      }
      setSaved((prev) => (prev.includes(objectRef.id) ? prev : [...prev, objectRef.id]))
      if (!reveal) {
        return
      }
      const state = useAppStore.getState()
      const sessionId = reveal.sessionId
      const sourceGroupId = sessionId
        ? state.unifiedTabsByWorktree[workspace]?.find((t) => t.entityId === sessionId)?.groupId
        : state.activeGroupIdByWorktree[workspace]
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
      active = false
      stop()
    }
  }, [scope.workspace, scope.host, scope.kind])
  const chartSymbols = useMemo(() => {
    const list = new Set<string>([...saved, ...(workspace.openChartSymbols ?? [])])
    if (sampleEnabled || list.size > 0) {
      list.add(SAMPLE_SERIES_META.symbol)
    }
    for (const item of assets) {
      if (item.asset.name.trim()) {
        list.add(item.asset.name.trim().toUpperCase())
      }
    }
    return [...list]
  }, [assets, saved, sampleEnabled, workspace.openChartSymbols])

  const rows = buildWorkspaceTreeRows({
    t,
    scope,
    current,
    active,
    sessions,
    chartSymbols,
    assetCount: watch && typeof watch === 'object' ? watch.entries.length : assets.length,
    automationsCount: 0,
    sampleEnabled,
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
      <div className="mb-1 flex items-center justify-between gap-1 px-1">
        <div className="min-w-0">
          <p className="text-2xs font-semibold uppercase tracking-wider text-worktree-sidebar-foreground/55">
            {t('investment.inThisWorkspace', 'In this workspace')}
          </p>
          <p className="truncate text-xs text-worktree-sidebar-foreground/80">{scope.title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted-inset"
                size="icon-xs"
                aria-label={t('investment.tree.newObject', 'Add research view')}
              >
                <Plus className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() =>
                  openRef({
                    kind: 'chart',
                    objectId: SAMPLE_SERIES_META.symbol,
                    label: SAMPLE_SERIES_META.symbol
                  })
                }
              >
                <LineChart className="size-3.5" />
                {t('investment.tree.openChart', 'Open Chart')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => openRef({ kind: 'world', objectId: 'world', label: labels.world })}
              >
                <Network className="size-3.5" />
                {labels.world}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  openRef({
                    kind: 'knowledge',
                    objectId: 'knowledge',
                    label: t('investment.knowledge', 'Knowledge')
                  })
                }
              >
                <BookOpen className="size-3.5" />
                {t('investment.knowledge', 'Knowledge')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  openRef({ kind: 'portfolio', objectId: 'portfolio', label: labels.portfolio })
                }
              >
                <Wallet className="size-3.5" />
                {labels.portfolio}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  openRef({ kind: 'watchlist', objectId: 'watch', label: labels.watch })
                }
              >
                <ListChecks className="size-3.5" />
                {labels.watch}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted-inset"
                size="icon-xs"
                aria-label={labels.setup}
                onClick={() => openRef({ kind: 'setup', objectId: 'setup', label: labels.setup })}
              >
                <SlidersHorizontal className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {labels.setup}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div ref={treeRef} role="tree" className="space-y-0.5" onKeyDown={handleTreeKeyDown}>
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
                row.selected && 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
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
              <Button
                type="button"
                size="toolbar"
                variant="ghost-inset"
                className="min-w-0 flex-1 justify-start"
                aria-current={row.selected ? 'page' : undefined}
                onClick={row.onOpen}
              >
                <Icon className="size-3.5 shrink-0 text-worktree-sidebar-foreground/70" />
                <span className="min-w-0 flex-1 truncate text-left">{row.label}</span>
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
              </Button>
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
    </nav>
  )
}
