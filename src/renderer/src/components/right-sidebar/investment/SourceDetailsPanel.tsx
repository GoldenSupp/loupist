import { FolderOpen, ShieldCheck } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useInvestmentContext } from '@/components/investment/investment-context'
import { parseInvestmentEntityId } from '@/components/investment/workspace-object-ref'
import { SAMPLE_SERIES_META } from '@/components/investment/sample-research-data'

export function SourceDetailsPanel(): React.JSX.Element {
  const t = useTranslate()
  const frontTab = useAppStore(selectFrontTab)
  const scope = useInvestmentContext()
  const parsed =
    frontTab?.contentType === 'investment' ? parseInvestmentEntityId(frontTab.entityId) : null
  const showRightSidebarFiles = useAppStore((s) => s.showRightSidebarFiles)

  const objectTitle =
    frontTab?.customLabel || frontTab?.label || t('rightSidebar.noSelection', 'Active workspace')
  const kindLabel = parsed ? parsed.ref.kind : (frontTab?.contentType ?? 'workspace')
  const revision = parsed?.ref.revision || SAMPLE_SERIES_META.revision

  return (
    <div
      data-source-details-panel="true"
      className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 text-xs text-foreground"
    >
      <div className="space-y-1 border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('rightSidebar.sourceDetails', 'Source details')}
          </p>
          <Badge variant="outline">{kindLabel}</Badge>
        </div>
        <h3 className="truncate text-sm font-medium text-foreground">{objectTitle}</h3>
        {scope ? (
          <p className="truncate text-muted-foreground">
            {scope.hostName} · {scope.title}
          </p>
        ) : null}
      </div>

      <dl className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <dt className="text-muted-foreground">{t('rightSidebar.evidenceSource', 'Source')}</dt>
          <dd className="text-right font-medium">
            {parsed?.ref.kind === 'chart'
              ? SAMPLE_SERIES_META.sourceLabel
              : parsed?.ref.kind === 'portfolio'
                ? t('rightSidebar.localProfilePaper', 'Local profile / paper')
                : parsed?.ref.kind === 'world'
                  ? t('investment.graph.snapshotLabel', 'Published World snapshot')
                  : t('rightSidebar.workspaceLocal', 'Local workspace')}
          </dd>
        </div>
        <div className="flex items-start justify-between gap-2">
          <dt className="text-muted-foreground">{t('rightSidebar.revision', 'Revision')}</dt>
          <dd className="font-mono tabular-nums text-foreground">{revision}</dd>
        </div>
        <div className="flex items-start justify-between gap-2">
          <dt className="text-muted-foreground">{t('rightSidebar.eventDate', 'Event date')}</dt>
          <dd className="font-mono tabular-nums text-foreground">{SAMPLE_SERIES_META.eventDate}</dd>
        </div>
        <div className="flex items-start justify-between gap-2">
          <dt className="text-muted-foreground">{t('rightSidebar.publishedAt', 'Published')}</dt>
          <dd className="font-mono tabular-nums text-foreground">
            {SAMPLE_SERIES_META.publishedAt}
          </dd>
        </div>
      </dl>

      <div className="space-y-1.5 rounded-md border border-border bg-muted/40 p-2.5">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <ShieldCheck className="size-3.5 text-muted-foreground" />
          <span>{t('rightSidebar.scopeBoundary', 'Scope & permissions')}</span>
        </div>
        <p className="leading-relaxed text-muted-foreground">
          {t(
            'rightSidebar.scopeBoundaryCopy',
            'Read-only inspection follows the focused pane. Portfolio writes and automation triggers require explicit confirmation in their destination surface.'
          )}
        </p>
      </div>

      <div className="mt-auto border-t border-border pt-3">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="w-full justify-start"
          onClick={() => showRightSidebarFiles()}
        >
          <FolderOpen className="size-3.5" />
          {t('rightSidebar.showDevTools', 'Show Files & dev tools')}
        </Button>
      </div>
    </div>
  )
}
