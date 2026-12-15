import { useLayoutEffect, useRef } from 'react'
import { PinOff } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { useInvestment, useInvestmentContext, type Context } from './investment-context'
import { workspaceKey, type InvestmentView } from './investment-state'
import { viewLabels } from './investment-labels'
import {
  isEmptyChartObjectId,
  parseInvestmentEntityId,
  type WorkspaceObjectRef
} from './workspace-object-ref'
import { ChartSurface } from './ChartSurface'
import { InvestmentSetup } from './InvestmentSetup'
import { KnowledgeHub } from './KnowledgeHub'
import { PortfolioSurface } from './PortfolioSurface'
import { Watchlist } from './Watchlist'
import { Cite, CitationText } from './SessionChoices'

export default function InvestmentPane({
  workspaceId,
  entityId,
  isFocused
}: {
  workspaceId: string
  entityId: string
  isFocused: boolean
}) {
  const t = useTranslate()
  const scope = useInvestmentContext()
  const parsed = parseInvestmentEntityId(entityId)
  const matchesScope =
    !!scope &&
    scope.workspace === workspaceId &&
    !!parsed &&
    parsed.host === scope.host &&
    parsed.ownerKind === scope.kind &&
    parsed.owner === scope.owner &&
    (parsed.instance ?? undefined) === (scope.instance ?? undefined)
  if (!scope || !matchesScope || !parsed) {
    return (
      <p className="p-5 text-sm text-muted-foreground">
        {t('investment.unavailable', 'This view is unavailable in the current workspace.')}
      </p>
    )
  }
  return (
    <Surface
      key={JSON.stringify([workspaceKey(scope), entityId])}
      scope={scope}
      objectRef={parsed.ref}
      isFocused={isFocused}
    />
  )
}

function Surface({
  scope,
  objectRef,
  isFocused
}: {
  scope: Context
  objectRef: WorkspaceObjectRef
  isFocused: boolean
}) {
  const t = useTranslate()
  const model = useInvestment(scope)
  const section = useRef<HTMLElement>(null)
  const wasReviewing = useRef(false)
  const { workspace, actions, current } = model
  const labels = viewLabels(t)
  const selection = objectRef.viewId === 'selection' ? objectRef.objectId : undefined
  const view: InvestmentView =
    objectRef.kind === 'watchlist'
      ? 'watch'
      : objectRef.kind === 'chart' || objectRef.kind === 'knowledge'
        ? 'world'
        : objectRef.kind
  const title =
    objectRef.kind === 'chart'
      ? isEmptyChartObjectId(objectRef.objectId) || objectRef.objectId.startsWith('watch:')
        ? t('investment.tree.charts', 'Charts')
        : t('investment.chart.paneTitle', '{{symbol}} · Chart', { symbol: objectRef.objectId })
      : objectRef.kind === 'knowledge'
        ? t('investment.knowledge', 'Knowledge')
        : view === 'custom' && current?.custom.enabled && current.customName
          ? current.customName
          : labels[view]
  const workspaceName = scope.workspaceName === scope.title ? null : scope.workspaceName
  const hasOwnHeader =
    objectRef.kind === 'chart' ||
    objectRef.kind === 'watchlist' ||
    objectRef.kind === 'portfolio' ||
    objectRef.kind === 'knowledge' ||
    objectRef.kind === 'world' ||
    objectRef.kind === 'lens'
  const headerSubtitle = [
    scope.host !== 'local' ? scope.hostName : null,
    scope.title,
    workspaceName
  ]
    .filter(Boolean)
    .join(' · ')
  const pin = workspace.pinned
  const stage =
    objectRef.kind === 'setup' && workspace.editing
      ? workspace.drafts.get(workspace.selected)?.review
        ? 'review'
        : 'editing'
      : 'read'
  useLayoutEffect(() => {
    const node = section.current
    const reviewing = stage === 'review'
    const reviewChanged = stage !== 'read' && reviewing !== wasReviewing.current
    wasReviewing.current = reviewing
    if (!isFocused || !node || (!reviewChanged && node.contains(document.activeElement))) {
      return
    }
    const target =
      reviewing || reviewChanged ? node.querySelector<HTMLElement>('[data-review-focus]') : null
    if (target) {
      target.focus()
    } else {
      node.focus({ preventScroll: true })
    }
  }, [isFocused, stage])
  return (
    <section
      tabIndex={-1}
      aria-label={title}
      ref={section}
      onKeyDown={(event) => {
        if (
          objectRef.kind === 'chart' &&
          event.target === event.currentTarget &&
          event.key === '/' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          const button = event.currentTarget.querySelector<HTMLButtonElement>(
            'button[aria-keyshortcuts="/"]:enabled'
          )
          if (button) {
            event.preventDefault()
            event.stopPropagation()
            button.click()
          }
        }
      }}
      className="@container scrollbar-sleek min-h-0 flex-1 overflow-y-auto bg-background text-sm text-foreground outline-none"
    >
      <div
        className={
          objectRef.kind === 'chart'
            ? 'flex h-full min-h-[480px] flex-col'
            : objectRef.kind === 'knowledge' ||
                objectRef.kind === 'world' ||
                objectRef.kind === 'lens'
              ? 'mx-auto flex w-full max-w-[1440px] flex-col gap-5 p-4 wrap-anywhere @md:p-5'
              : 'mx-auto flex max-w-4xl flex-col gap-5 p-4 wrap-anywhere @md:p-6'
        }
      >
        <header className={hasOwnHeader ? 'sr-only' : 'space-y-0.5'}>
          {headerSubtitle ? (
            <p className="text-xs text-muted-foreground">{headerSubtitle}</p>
          ) : null}
          <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        </header>
        {pin && !pin.grantId && isFocused && (
          <aside className="space-y-2 rounded-lg border p-3">
            <CitationText citation={pin.citation} />
            <Button
              variant="ghost"
              size="toolbar"
              onClick={() => actions.update({ pinned: undefined })}
            >
              <PinOff />
              {t('investment.unpin', 'Unpin revision')}
            </Button>
            <Cite model={model} citation={pin.citation} />
          </aside>
        )}
        {objectRef.kind === 'chart' ? (
          <ChartSurface
            key={JSON.stringify([objectRef, scope.chartDirectory])}
            model={model}
            symbol={objectRef.objectId}
            revision={objectRef.revision}
            openCsvOnMount={objectRef.revision === 'csv-pending'}
          />
        ) : objectRef.kind === 'knowledge' ? (
          <KnowledgeHub key="knowledge" model={model} initialTab="world" />
        ) : objectRef.kind === 'setup' ? (
          <InvestmentSetup model={model} />
        ) : objectRef.kind === 'watchlist' ? (
          <Watchlist model={model} initialEntryId={selection} />
        ) : objectRef.kind === 'portfolio' ? (
          <PortfolioSurface model={model} initialBookId={selection} />
        ) : (
          <KnowledgeHub
            model={model}
            initialIdeaId={objectRef.kind === 'lens' ? selection : undefined}
            initialEntityId={objectRef.viewId === 'entity' ? objectRef.objectId : undefined}
            initialGraph={objectRef.viewId === 'graph' || objectRef.viewId === 'entity'}
            initialTab={
              objectRef.kind === 'lens' || objectRef.kind === 'custom' ? objectRef.kind : 'world'
            }
          />
        )}
      </div>
    </section>
  )
}
