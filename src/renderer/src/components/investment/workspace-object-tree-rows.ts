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
import { SAMPLE_SERIES_META } from './sample-research-data'
import type { Configuration, Session } from './investment-state'
import { objectEntityId, type WorkspaceObjectRef } from './workspace-object-ref'
import type { Context } from './investment-context'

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
  chartSymbols: readonly string[]
  assetCount: number
  automationsCount: number
  sampleEnabled: boolean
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
    chartSymbols,
    assetCount,
    automationsCount,
    sampleEnabled,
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
    { kind: 'knowledge', objectId: 'knowledge', label: t('investment.knowledge', 'Knowledge') },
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

  return [
    {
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
    },
    ...(expandedSections.sessions
      ? sessions.map((session) => ({
          id: `session:${session.id}`,
          label: session.label,
          icon: MessagesSquare,
          selected: active?.contentType === 'agent-session' && active.entityId === session.id,
          onOpen: () => openSession(session.id)
        }))
      : []),
    {
      id: 'charts',
      label: t('investment.tree.charts', 'Charts'),
      icon: LineChart,
      meta: chartSymbols.length > 0 ? String(chartSymbols.length) : undefined,
      selected: isSelected({ kind: 'chart', objectId: SAMPLE_SERIES_META.symbol }),
      expandable: {
        expanded: expandedSections.charts,
        onToggle: () => toggleSection('charts')
      },
      onOpen: () =>
        openRef({
          kind: 'chart',
          objectId: SAMPLE_SERIES_META.symbol,
          label: SAMPLE_SERIES_META.symbol
        }),
      onOpenBeside: () =>
        openRef(
          { kind: 'chart', objectId: SAMPLE_SERIES_META.symbol, label: SAMPLE_SERIES_META.symbol },
          true
        )
    },
    ...(expandedSections.charts
      ? chartSymbols.map((sym) => ({
          id: `chart:${sym}`,
          label: sym === SAMPLE_SERIES_META.symbol ? `${sym} · ${SAMPLE_SERIES_META.market}` : sym,
          icon: LineChart,
          delta: sym === SAMPLE_SERIES_META.symbol ? { text: '+8.58%', positive: true } : undefined,
          selected: isSelected({ kind: 'chart', objectId: sym }),
          onOpen: () => openRef({ kind: 'chart', objectId: sym, label: sym }),
          onOpenBeside: () => openRef({ kind: 'chart', objectId: sym, label: sym }, true)
        }))
      : []),
    {
      id: 'world',
      label: labels.world,
      icon: Network,
      meta: sampleEnabled ? t('investment.tree.worldSampleNodes', '3 nodes') : undefined,
      selected: isSelected({ kind: 'world', objectId: 'world' }),
      onOpen: () => openRef({ kind: 'world', objectId: 'world', label: labels.world }),
      onOpenBeside: () => openRef({ kind: 'world', objectId: 'world', label: labels.world }, true)
    },
    {
      id: 'knowledge',
      label: t('investment.knowledge', 'Knowledge'),
      icon: BookOpen,
      meta: String(knowledgeChildren.length),
      selected: isSelected({ kind: 'knowledge', objectId: 'knowledge' }),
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
    },
    ...(expandedSections.knowledge
      ? knowledgeChildren.slice(1).map((child) => ({
          id: `knowledge:${child.kind}:${child.objectId}`,
          label: child.label ?? child.objectId,
          icon: child.kind === 'lens' ? Telescope : BookOpen,
          selected: isSelected(child),
          onOpen: () => openRef(child),
          onOpenBeside: () => openRef(child, true)
        }))
      : []),
    {
      id: 'portfolio',
      label: labels.portfolio,
      icon: Wallet,
      meta: sampleEnabled ? t('investment.tree.proposed', '1 proposed') : undefined,
      selected: isSelected({ kind: 'portfolio', objectId: 'portfolio' }),
      onOpen: () => openRef({ kind: 'portfolio', objectId: 'portfolio', label: labels.portfolio }),
      onOpenBeside: () =>
        openRef({ kind: 'portfolio', objectId: 'portfolio', label: labels.portfolio }, true)
    },
    {
      id: 'watchlist',
      label: labels.watch,
      icon: ListChecks,
      meta: String(assetCount || (sampleEnabled ? 3 : 0)),
      selected: isSelected({ kind: 'watchlist', objectId: 'watch' }),
      onOpen: () => openRef({ kind: 'watchlist', objectId: 'watch', label: labels.watch }),
      onOpenBeside: () =>
        openRef({ kind: 'watchlist', objectId: 'watch', label: labels.watch }, true)
    },
    {
      id: 'automations',
      label: t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations'),
      icon: CalendarClock,
      meta: automationsCount > 0 ? String(automationsCount) : undefined,
      selected: false,
      onOpen: openAutomations
    }
  ]
}
