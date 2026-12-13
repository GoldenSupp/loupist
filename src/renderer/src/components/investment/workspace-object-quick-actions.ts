import { Info, LineChart, Network, Wallet } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { resolveInvestmentContextSnapshot } from './investment-context'
import { openWorkspaceObject } from './workspace-object-opener'
import { SAMPLE_SERIES_META } from './sample-research-data'
import type { CmdJQuickAction } from '../cmd-j/quick-actions'
import { getWorkspaceScopedActionAvailability } from '../cmd-j/quick-action-context'

export function getWorkspaceObjectQuickActions(): CmdJQuickAction[] {
  return [
    {
      id: 'open-chart',
      kind: 'action',
      title: translate('investment.cmdJ.openChart', 'Open Chart'),
      description: translate(
        'investment.cmdJ.openChartDesc',
        'Open a price chart in the active workspace.'
      ),
      icon: LineChart,
      verbKeywords: ['open chart', 'chart', 'luma', 'price'],
      isAvailable: getWorkspaceScopedActionAvailability,
      run: async (ctx) => {
        const scope = resolveInvestmentContextSnapshot(useAppStore.getState())
        if (!scope) {
          return { status: 'unavailable', reason: 'no-active-workspace' }
        }
        openWorkspaceObject(
          scope,
          { kind: 'chart', objectId: SAMPLE_SERIES_META.symbol, label: SAMPLE_SERIES_META.symbol },
          'focus',
          { kind: 'user', targetGroupId: ctx.activeGroupId ?? undefined }
        )
        return { status: 'ok' }
      }
    },
    {
      id: 'open-world',
      kind: 'action',
      title: translate('investment.cmdJ.openWorld', 'Open World'),
      description: translate(
        'investment.cmdJ.openWorldDesc',
        'Open the World graph in the active workspace.'
      ),
      icon: Network,
      verbKeywords: ['open world', 'world', 'graph'],
      isAvailable: getWorkspaceScopedActionAvailability,
      run: async (ctx) => {
        const scope = resolveInvestmentContextSnapshot(useAppStore.getState())
        if (!scope) {
          return { status: 'unavailable', reason: 'no-active-workspace' }
        }
        openWorkspaceObject(
          scope,
          { kind: 'world', objectId: 'world', label: translate('investment.worldLabel', 'World') },
          'focus',
          {
            kind: 'user',
            targetGroupId: ctx.activeGroupId ?? undefined
          }
        )
        return { status: 'ok' }
      }
    },
    {
      id: 'open-portfolio',
      kind: 'action',
      title: translate('investment.cmdJ.openPortfolio', 'Open Portfolio'),
      description: translate(
        'investment.cmdJ.openPortfolioDesc',
        'Open the Portfolio ledger in the active workspace.'
      ),
      icon: Wallet,
      verbKeywords: ['open portfolio', 'portfolio', 'holdings'],
      isAvailable: getWorkspaceScopedActionAvailability,
      run: async (ctx) => {
        const scope = resolveInvestmentContextSnapshot(useAppStore.getState())
        if (!scope) {
          return { status: 'unavailable', reason: 'no-active-workspace' }
        }
        openWorkspaceObject(
          scope,
          {
            kind: 'portfolio',
            objectId: 'portfolio',
            label: translate('investment.portfolio', 'Portfolio')
          },
          'focus',
          { kind: 'user', targetGroupId: ctx.activeGroupId ?? undefined }
        )
        return { status: 'ok' }
      }
    },
    {
      id: 'show-source-details',
      kind: 'action',
      title: translate('investment.cmdJ.showSource', 'Show Source Details'),
      description: translate(
        'investment.cmdJ.showSourceDesc',
        'Open the right inspector on Source details.'
      ),
      icon: Info,
      verbKeywords: ['show source', 'source details', 'inspector', 'evidence'],
      isAvailable: getWorkspaceScopedActionAvailability,
      run: async () => {
        const store = useAppStore.getState()
        store.setRightSidebarTab('source-details')
        store.setRightSidebarOpen(true)
        return { status: 'ok' }
      }
    }
  ]
}
