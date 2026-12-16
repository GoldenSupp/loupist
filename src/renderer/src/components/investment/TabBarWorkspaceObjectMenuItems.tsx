import { useAppStoreKey } from '@/store/use-app-store-keys'
import { BookOpen, LineChart, ListChecks, Wallet } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { resolveInvestmentContextSnapshot } from './investment-context'
import { openWorkspaceObject } from './workspace-object-opener'
import { defaultChartRef, type WorkspaceObjectRef } from './workspace-object-ref'

export function TabBarWorkspaceObjectMenuItems({
  groupId
}: {
  groupId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const activeBucket = useAppStoreKey('activeWorktreeId')
  if (!activeBucket) {
    return null
  }

  const openInGroup = (ref: WorkspaceObjectRef): void => {
    const scope = resolveInvestmentContextSnapshot(useAppStore.getState())
    if (!scope) {
      return
    }
    openWorkspaceObject(scope, ref, 'focus', { kind: 'user', targetGroupId: groupId })
  }

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t('investment.menu.research', 'Research')}</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => openInGroup(defaultChartRef(t))}>
        <LineChart className="size-4" />
        {t('investment.tree.openChart', 'Open Chart')}
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() =>
          openInGroup({
            kind: 'knowledge',
            objectId: 'knowledge',
            label: t('investment.knowledge', 'Knowledge')
          })
        }
      >
        <BookOpen className="size-4" />
        {t('investment.knowledge', 'Knowledge')}
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() =>
          openInGroup({
            kind: 'portfolio',
            objectId: 'portfolio',
            label: t('investment.portfolio', 'Portfolio')
          })
        }
      >
        <Wallet className="size-4" />
        {t('investment.portfolio', 'Portfolio')}
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() =>
          openInGroup({
            kind: 'watchlist',
            objectId: 'watch',
            label: t('investment.watch', 'Watchlist')
          })
        }
      >
        <ListChecks className="size-4" />
        {t('investment.watch', 'Watchlist')}
      </DropdownMenuItem>
    </>
  )
}
