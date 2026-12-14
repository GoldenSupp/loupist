import {
  BookOpen,
  CalendarClock,
  LineChart,
  ListChecks,
  MessagesSquare,
  Network,
  Telescope,
  Wallet
} from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import { viewLabels } from './investment-labels'
import type { SidebarTreePrefs } from './investment-view-prefs'
import { SAMPLE_SERIES_META } from './sample-research-data'
import type { Configuration, Session } from './investment-state'
import { defaultChartRef, objectEntityId, type WorkspaceObjectRef } from './workspace-object-ref'
import type { Context } from './investment-context'

export type WorkspaceTreeChartItem = {
  symbol: string
  label: string
}

export type WorkspaceTreeItemRow = {
  id: string
  label: string
  icon: typeof LineChart
  meta?: string
  delta?: { text: string; positive: boolean }
  selected: boolean
  onOpen: () => void
  onOpenBeside?: () => void
  expandable?: {
    expanded: boolean
    onToggle: () => void
  }
}

export function buildWorkspaceTreeRows(params: {
  t: Translate
  scope: Context
  current: Configuration | undefined
  active: { contentType: string; entityId: string } | null | undefined
  sessions: readonly Session[]
  chartItems: readonly WorkspaceTreeChartItem[]
  assetCount: number
  knowledgeEntityCount?: number
  automationsCount?: number
  automationsActive?: boolean
  sampleEnabled: boolean
  hiddenSections?: SidebarTreePrefs
  expandedSections: Record<string, boolean>
  toggleSection: (key: string) => void
  openRef: (ref: WorkspaceObjectRef, beside?: boolean) => void
  openSession: (sessionId: string) => void
  openAutomations: () => void
}): WorkspaceTreeItemRow[] {
  const {
    t,
    scope,
    current,
    active,
    sessions,
    chartItems,
    assetCount,
    knowledgeEntityCount,
    automationsCount,
    sampleEnabled,
    hiddenSections,
    expandedSections,
    toggleSection,
    openRef,
    openSession,
    openAutomations
  } = params
  const labels = viewLabels(t)
  const isSelected = (ref: WorkspaceObjectRef): boolean =>
    active?.contentType === 'investment' && active.entityId === objectEntityId(scope, ref)

  const knowledgeChildren: WorkspaceObjectRef[] = [
    { kind: 'world', objectId: 'world', label: labels.world },
    ...(current?.lens.enabled
      ? [{ kind: 'lens' as const, objectId: 'lens', label: labels.lens }]
      : []),
    ...(current?.custom.enabled
      ? [
          {
            kind: 'custom' as const,
            objectId: 'custom',
            label: current.customName || labels.custom
          }
        ]
      : [])
  ]

  const rows: WorkspaceTreeItemRow[] = []

  if (!hiddenSections?.hideSessions) {
    rows.push({
      id: 'sessions',
      label: t('investment.tree.sessions', 'Sessions'),
      icon: MessagesSquare,
      meta: String(sessions.length),
      selected: false,
      expandable: {
        expanded: expandedSections.sessions,
        onToggle: () => toggleSection('sessions')
      },
      onOpen: () => {
        if (sessions[0]) {
          openSession(sessions[0].id)
        } else {
          toggleSection('sessions')
        }
      }
    })
    if (expandedSections.sessions) {
      for (const session of sessions) {
        rows.push({
          id: `session:${session.id}`,
          label: session.label,
          icon: MessagesSquare,
          selected: active?.contentType === 'agent-session' && active.entityId === session.id,
          onOpen: () => openSession(session.id)
        })
      }
    }
  }

  if (!hiddenSections?.hideCharts) {
    const primaryChartRef = chartItems[0]
      ? { kind: 'chart' as const, objectId: chartItems[0].symbol, label: chartItems[0].label }
      : defaultChartRef(t)
    rows.push({
      id: 'charts',
      label: t('investment.tree.charts', 'Charts'),
      icon: LineChart,
      meta: chartItems.length > 0 ? String(chartItems.length) : undefined,
      selected:
        isSelected(defaultChartRef(t)) ||
        (!expandedSections.charts &&
          chartItems.some((item) => isSelected({ kind: 'chart', objectId: item.symbol }))),
      expandable: {
        expanded: expandedSections.charts,
        onToggle: () => toggleSection('charts')
      },
      onOpen: () => openRef(primaryChartRef),
      onOpenBeside: () => openRef(primaryChartRef, true)
    })
    if (expandedSections.charts) {
      for (const item of chartItems) {
        rows.push({
          id: `chart:${item.symbol}`,
          label: item.label,
          icon: LineChart,
          delta:
            sampleEnabled && item.symbol === SAMPLE_SERIES_META.symbol
              ? { text: '+8.58%', positive: true }
              : undefined,
          selected: isSelected({ kind: 'chart', objectId: item.symbol }),
          onOpen: () => openRef({ kind: 'chart', objectId: item.symbol, label: item.symbol }),
          onOpenBeside: () =>
            openRef({ kind: 'chart', objectId: item.symbol, label: item.symbol }, true)
        })
      }
    }
  }

  rows.push({
    id: 'knowledge',
    label: t('investment.knowledge', 'Knowledge'),
    icon: BookOpen,
    meta:
      knowledgeEntityCount && knowledgeEntityCount > 0
        ? String(knowledgeEntityCount)
        : sampleEnabled
          ? t('investment.tree.worldSampleNodes', '3 entities')
          : undefined,
    selected:
      isSelected({ kind: 'knowledge', objectId: 'knowledge' }) ||
      isSelected({ kind: 'world', objectId: 'world' }),
    expandable: {
      expanded: expandedSections.knowledge,
      onToggle: () => toggleSection('knowledge')
    },
    onOpen: () =>
      openRef({
        kind: 'knowledge',
        objectId: 'knowledge',
        label: t('investment.knowledge', 'Knowledge')
      }),
    onOpenBeside: () =>
      openRef(
        {
          kind: 'knowledge',
          objectId: 'knowledge',
          label: t('investment.knowledge', 'Knowledge')
        },
        true
      )
  })
  if (expandedSections.knowledge) {
    for (const child of knowledgeChildren) {
      rows.push({
        id: `knowledge:${child.kind}:${child.objectId}`,
        label: child.label ?? child.objectId,
        icon: child.kind === 'world' ? Network : child.kind === 'lens' ? Telescope : BookOpen,
        selected: isSelected(child),
        onOpen: () => openRef(child),
        onOpenBeside: () => openRef(child, true)
      })
    }
  }

  rows.push(
    {
      id: 'portfolio',
      label: labels.portfolio,
      icon: Wallet,
      selected: isSelected({ kind: 'portfolio', objectId: 'portfolio' }),
      onOpen: () => openRef({ kind: 'portfolio', objectId: 'portfolio', label: labels.portfolio }),
      onOpenBeside: () =>
        openRef({ kind: 'portfolio', objectId: 'portfolio', label: labels.portfolio }, true)
    },
    {
      id: 'watchlist',
      label: labels.watch,
      icon: ListChecks,
      meta: assetCount > 0 ? String(assetCount) : undefined,
      selected: isSelected({ kind: 'watchlist', objectId: 'watch' }),
      onOpen: () => openRef({ kind: 'watchlist', objectId: 'watch', label: labels.watch }),
      onOpenBeside: () =>
        openRef({ kind: 'watchlist', objectId: 'watch', label: labels.watch }, true)
    }
  )

  if (!hiddenSections?.hideAutomations) {
    rows.push({
      id: 'automations',
      label: t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations'),
      icon: CalendarClock,
      meta: automationsCount === undefined ? undefined : String(automationsCount),
      selected: !!params.automationsActive,
      onOpen: openAutomations
    })
  }

  return rows
}
