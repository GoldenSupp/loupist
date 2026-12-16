import { useAppStoreKeyWhen } from '@/store/use-app-store-keys'
import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  matchPaletteExtraFields,
  type PaletteExtraResult,
  type PaletteExtraSource
} from '../cmd-j/palette-extra-results'
import { resolveInvestmentContextSnapshot } from './investment-context'
import { openWorkspaceObject } from './workspace-object-opener'
import { workspaceObjectIcon } from './workspace-object-icons'
import { defaultChartRef, type WorkspaceObjectRef } from './workspace-object-ref'

type CatalogEntry = {
  id: string
  title: string
  subtitle: string
  ref: WorkspaceObjectRef
}

function getObjectEntries(t: Translate): readonly CatalogEntry[] {
  const knowledgeLabel = t('investment.knowledge', 'Knowledge')
  const portfolioLabel = t('investment.portfolio', 'Portfolio')
  const watchLabel = t('investment.watch', 'Watchlist')
  const chartsLabel = t('investment.tree.charts', 'Charts')
  return [
    {
      id: 'loupist-chart',
      title: chartsLabel,
      subtitle: t('investment.palette.chartSubtitle', 'Saved workspace charts'),
      ref: defaultChartRef(t)
    },
    {
      id: 'loupist-knowledge',
      title: knowledgeLabel,
      subtitle: t('investment.palette.knowledgeSubtitle', 'World graph and Lens'),
      ref: { kind: 'knowledge', objectId: 'knowledge', label: knowledgeLabel }
    },
    {
      id: 'loupist-portfolio',
      title: portfolioLabel,
      subtitle: t('investment.palette.portfolioSubtitle', 'Holdings & pending changes'),
      ref: { kind: 'portfolio', objectId: 'portfolio', label: portfolioLabel }
    },
    {
      id: 'loupist-watchlist',
      title: watchLabel,
      subtitle: t('investment.palette.watchlistSubtitle', 'Tracked symbols'),
      ref: { kind: 'watchlist', objectId: 'watch', label: watchLabel }
    }
  ]
}

/** Contributes safe active-workspace research objects to the Cmd+J palette (zero remote reads). */
export function useWorkspaceObjectPaletteSource({
  query,
  visible
}: {
  query: string
  visible: boolean
}): PaletteExtraSource | null {
  const t = useTranslate()
  const activeWorktreeId = useAppStoreKeyWhen(visible, 'activeWorktreeId', (id) => id, null)
  const trimmed = query.trim()

  return useMemo(() => {
    if (!visible || !activeWorktreeId) {
      return null
    }
    const entries = getObjectEntries(t)
    const results: PaletteExtraResult[] = []
    entries.forEach((entry, index) => {
      const Icon = workspaceObjectIcon(entry.ref.kind)
      const match = trimmed
        ? matchPaletteExtraFields(
            entry.id,
            [
              { id: 'title', text: entry.title, role: 'primary' },
              { id: 'subtitle', text: entry.subtitle, role: 'secondary' }
            ],
            trimmed
          )
        : null
      if (trimmed && !match) {
        return
      }
      results.push({
        id: entry.id,
        title: entry.title,
        titleRanges: match?.rangesByField.get('title') ?? [],
        rank: match?.rank ?? null,
        qualityClass: match?.qualityClass ?? null,
        lastActiveAt: null,
        order: index,
        leading: <Icon className="size-4 text-muted-foreground" />,
        line: <span className="text-xs text-muted-foreground">{entry.subtitle}</span>,
        onSelect: () => {
          const scope = resolveInvestmentContextSnapshot(useAppStore.getState())
          if (scope) {
            openWorkspaceObject(scope, entry.ref, 'focus', { kind: 'user' })
          }
        }
      })
    })
    return {
      id: 'loupist-workspace-objects',
      catalogSize: entries.length,
      sectionLabel: () => t('investment.inThisWorkspace', 'In this workspace'),
      emptyQueryCap: 4,
      emptyQueryPlacement: 'last',
      typedPlacement: 'before-workspaces',
      leadsOnTie: false,
      results
    }
  }, [activeWorktreeId, t, trimmed, visible])
}
