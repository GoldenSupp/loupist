import { FolderOpen } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useInvestmentContext } from '@/components/investment/investment-context'
import { workspaceKey } from '@/components/investment/investment-state'
import {
  localizedWorkspaceObjectKindLabel,
  parseInvestmentEntityId
} from '@/components/investment/workspace-object-ref'
import { SAMPLE_SERIES_META } from '@/components/investment/sample-research-data'
import {
  authorityBadgeVariant,
  formatAuthorityLabel
} from '@/components/investment/world-canvas/world-authority'
import { useWorldInspectorSnapshot } from '@/components/investment/world-canvas/world-inspector-sync'

export function SourceDetailsPanel(): React.JSX.Element {
  const t = useTranslate()
  const frontTab = useAppStore(selectFrontTab)
  const scope = useInvestmentContext()
  const parsed =
    frontTab?.contentType === 'investment' ? parseInvestmentEntityId(frontTab.entityId) : null
  const showRightSidebarFiles = useAppStore((s) => s.showRightSidebarFiles)
  const worldSnapshot = useWorldInspectorSnapshot(scope ? workspaceKey(scope) : null)

  const objectTitle =
    frontTab?.customLabel ||
    (parsed ? localizedWorkspaceObjectKindLabel(parsed.ref.kind, t) : null) ||
    frontTab?.label ||
    t('rightSidebar.noSelection', 'Active workspace')
  const rawKind = parsed ? parsed.ref.kind : (frontTab?.contentType ?? 'workspace')
  const kindLabel =
    rawKind === 'chart'
      ? t('investment.kind.chart', 'Chart')
      : rawKind === 'watchlist'
        ? t('investment.watch', 'Watchlist')
        : rawKind === 'portfolio'
          ? t('investment.portfolio', 'Portfolio')
          : rawKind === 'knowledge' || rawKind === 'world' || rawKind === 'lens'
            ? t('investment.knowledge', 'Knowledge')
            : rawKind === 'agent-session'
              ? t('investment.portfolioView.source.chat', 'Chat')
              : rawKind
  const sample =
    parsed?.ref.kind === 'chart' &&
    parsed.ref.objectId === SAMPLE_SERIES_META.symbol &&
    parsed.ref.sampleId === SAMPLE_SERIES_META.revision &&
    !parsed.ref.revision
  const revision = parsed?.ref.revision || (sample ? SAMPLE_SERIES_META.revision : undefined)
  const subtitle = scope
    ? scope.host !== 'local'
      ? `${scope.hostName} · ${scope.title}`
      : scope.title
    : null

  return (
    <div
      data-source-details-panel="true"
      className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 text-xs text-foreground"
    >
      <div className="space-y-1 border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-2xs font-medium text-muted-foreground">
            {t('rightSidebar.inspectorTitle', 'Inspector')}
          </p>
          <Badge variant="outline">{kindLabel}</Badge>
        </div>
        <h3 className="truncate text-sm font-medium text-foreground">{objectTitle}</h3>
        {subtitle ? <p className="truncate text-muted-foreground">{subtitle}</p> : null}
      </div>

      <dl className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <dt className="text-muted-foreground">{t('rightSidebar.evidenceSource', 'Source')}</dt>
          <dd className="text-right font-medium">
            {sample
              ? t('rightSidebar.sampleCsvSource', 'Sample CSV · Read-only')
              : parsed?.ref.kind === 'portfolio'
                ? t('rightSidebar.workspacePortfolio', 'Workspace portfolio')
                : parsed?.ref.kind === 'world' ||
                    parsed?.ref.kind === 'knowledge' ||
                    parsed?.ref.kind === 'lens'
                  ? t('rightSidebar.knowledgeGraph', 'Knowledge graph')
                  : t('rightSidebar.workspaceLocal', 'Workspace')}
          </dd>
        </div>
        {revision && (
          <div className="flex items-start justify-between gap-2">
            <dt className="text-muted-foreground">{t('rightSidebar.revision', 'Revision')}</dt>
            <dd className="font-mono tabular-nums text-foreground">{revision}</dd>
          </div>
        )}
        {sample && (
          <>
            <div className="flex items-start justify-between gap-2">
              <dt className="text-muted-foreground">{t('rightSidebar.eventDate', 'Event date')}</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {SAMPLE_SERIES_META.eventDate}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-2">
              <dt className="text-muted-foreground">{t('rightSidebar.publishedAt', 'Updated')}</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {SAMPLE_SERIES_META.publishedAt}
              </dd>
            </div>
          </>
        )}
      </dl>

      {(parsed?.ref.kind === 'world' || parsed?.ref.kind === 'knowledge') && worldSnapshot ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-2xs font-medium text-muted-foreground">
            {t('investment.worldCanvas.inspectorTitle', 'Citation & authority inspector')}
          </p>
          <p className="font-medium text-foreground break-words">{worldSnapshot.title}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={authorityBadgeVariant(worldSnapshot.highestRank)}>
              {formatAuthorityLabel(worldSnapshot.highestRank, t)}
            </Badge>
            {worldSnapshot.contestedCount > 0 ? (
              <Badge variant="warning">
                {t('investment.worldCanvas.contestedCount', 'Contested {{count}}', {
                  count: worldSnapshot.contestedCount
                })}
              </Badge>
            ) : null}
            {worldSnapshot.hasCustomConnector ? (
              <Badge variant="compactOutline">
                {t('investment.worldCanvas.customConnectorNotice', 'External connector')}
              </Badge>
            ) : null}
          </div>
          <p className="text-2xs text-muted-foreground">
            {t('investment.worldCanvas.factsCountShort', '{{count}} facts', {
              count: worldSnapshot.evidenceCount
            })}
          </p>
        </div>
      ) : null}

      <div className="mt-auto border-t border-border pt-3">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="w-full justify-start"
          onClick={() => showRightSidebarFiles()}
        >
          <FolderOpen className="size-3.5" />
          {t('rightSidebar.showDevTools', 'Show Files & tools')}
        </Button>
      </div>
    </div>
  )
}
