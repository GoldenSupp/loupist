import { AlertTriangle, FileText, Trash2, Undo2, X } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { adjusted } from '../../../../../shared/loupist/lens'
import type { WorldHit, WorldPage } from '../../../../../shared/loupist/world-query'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import type { LastDeletedWorldFact } from './use-world-fact-actions'
import {
  authorityBadgeVariant,
  classifyOriginTaint,
  formatAuthorityLabel,
  formatObservationAmount,
  formatObservationPeriod
} from './world-authority'

export function WorldInspectorUndoBanner({
  item,
  restoring,
  onUndo,
  onDismiss
}: {
  item: LastDeletedWorldFact | null
  restoring: boolean
  onUndo: () => void
  onDismiss: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!item?.restore) {
    return null
  }
  return (
    <div
      data-world-inspector-undo="true"
      className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2 text-2xs"
    >
      <span className="min-w-0 truncate text-muted-foreground">{item.summary}</span>
      <div className="flex shrink-0 items-center gap-1">
        <Button type="button" size="xs" variant="outline" disabled={restoring} onClick={onUndo}>
          <Undo2 className="size-3" />
          {t('common.undo', 'Undo')}
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t('investment.close', 'Close')}
          onClick={onDismiss}
        >
          <X className="size-3" />
        </Button>
      </div>
    </div>
  )
}

export type WorldEvidenceDisplay = { showDates: boolean; showRevisions: boolean }

export function WorldInspectorWitness({
  display,
  hit,
  contested = false,
  onDelete,
  deleting = false
}: {
  display: WorldEvidenceDisplay
  hit: WorldHit
  contested?: boolean
  onDelete?: (hit: WorldHit) => void
  deleting?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const taint = classifyOriginTaint(hit.originTaintJson)
  const recordedDate = hit.recordedAt ? hit.recordedAt.slice(0, 10) : ''
  const obs = hit.observation
  const amountText = obs ? formatObservationAmount(obs) : null
  const periodText = obs
    ? formatObservationPeriod(obs.measurement.startUs, obs.measurement.endUs)
    : null
  const nonGaap = obs && adjusted(obs.measurement)
  const cell = hit.citation.cell
  const revisionShort = hit.citation.revisionId.slice(0, 8)
  const formattedDate = recordedDate
    ? new Date(`${recordedDate}T00:00:00Z`).toLocaleDateString(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC'
      })
    : ''

  return (
    <article
      data-world-witness={hit.revisionId}
      className={
        contested
          ? 'space-y-1.5 rounded-md border border-status-warning-border bg-status-warning-background/40 p-2.5 text-xs'
          : 'space-y-1.5 rounded-md border border-border bg-background p-2.5 text-xs'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant={authorityBadgeVariant(hit.authorityRank)}>
            {formatAuthorityLabel(hit.authorityRank, t)}
          </Badge>
          {contested ? (
            <Badge variant="warning">
              <AlertTriangle className="size-3" />
              {t('investment.worldCanvas.contestedSide', 'Conflicting witness')}
            </Badge>
          ) : null}
          {taint.hasCustomConnector ? (
            <Badge variant="compactOutline">
              {t('investment.worldCanvas.customConnectorNotice', 'External connector')}
            </Badge>
          ) : null}
          {!taint.hasCustomConnector && taint.hasExternalText ? (
            <Badge variant="compactMuted">
              {t('investment.worldCanvas.externalTextNotice', 'External text')}
            </Badge>
          ) : null}
          {nonGaap ? (
            <Badge variant="compactMuted">
              {t('investment.worldCanvas.nonGaapBadge', 'Non-GAAP')}
            </Badge>
          ) : null}
          {hit.historical ? (
            <Badge variant="compactMuted">
              {t('investment.worldCanvas.historicalBadge', 'Prior period')}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {display.showDates && formattedDate ? (
            <span className="font-mono text-2xs text-muted-foreground tabular-nums">
              {formattedDate}
            </span>
          ) : null}
          {onDelete ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted-destructive"
              disabled={deleting}
              aria-label={t('investment.worldCanvas.deleteFact', 'Remove fact')}
              data-world-delete-witness={hit.revisionId}
              onClick={() => onDelete(hit)}
            >
              <Trash2 className="size-3" />
            </Button>
          ) : null}
        </div>
      </div>

      {amountText ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-semibold text-foreground tabular-nums">{amountText}</span>
          {periodText ? (
            <span className="font-mono text-2xs text-muted-foreground">{periodText}</span>
          ) : null}
        </div>
      ) : (
        <p className="font-medium text-foreground break-words">
          {hit.from} · <span className="text-muted-foreground">{hit.relation}</span> · {hit.to}
        </p>
      )}

      <blockquote className="border-l-2 border-border pl-2.5 text-foreground/90 whitespace-pre-wrap break-words">
        {hit.excerpt}
      </blockquote>

      <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
        <FileText className="size-3 shrink-0" />
        <span className="truncate font-medium text-foreground/80">{hit.title}</span>
        {cell ? (
          <span className="font-mono">
            #{cell.row} {cell.pointer}
          </span>
        ) : (
          <span className="font-mono">
            {t('investment.worldCanvas.byteSpan', 'bytes {{start}}–{{end}}', {
              start: hit.citation.byteStart,
              end: hit.citation.byteEnd
            })}
          </span>
        )}
        {display.showRevisions && (
          <span className="ml-auto font-mono" title={hit.citation.revisionId}>
            {revisionShort}
          </span>
        )}
      </div>
    </article>
  )
}

export function WorldInspectorIdle({
  page,
  lastDeleted,
  restoring,
  onUndo,
  onDismissUndo,
  onSelectContested
}: {
  page: WorldPage
  lastDeleted: LastDeletedWorldFact | null
  restoring: boolean
  onUndo: () => void
  onDismissUndo: () => void
  onSelectContested: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const contestedNodes = page.nodes.filter((node) => node.contestedCount > 0).length
  const supernodeCount = page.nodes.filter((node) => node.kind === 'supernode').length

  return (
    <aside
      aria-label={t('investment.worldCanvas.inspectorTitle', 'Citation & authority inspector')}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3.5 text-xs"
    >
      <WorldInspectorUndoBanner
        item={lastDeleted}
        restoring={restoring}
        onUndo={onUndo}
        onDismiss={onDismissUndo}
      />
      <div className="space-y-1 border-b border-border pb-2.5">
        <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('investment.worldCanvas.inspectorShortTitle', 'Inspector')}
        </p>
        <p className="font-medium text-foreground">
          {t(
            'investment.worldCanvas.inspectorIdleHeading',
            'Select a node or link to inspect sources'
          )}
        </p>
        <p className="text-muted-foreground">
          {supernodeCount > 0
            ? t(
                'investment.worldCanvas.inspectorClusterHint',
                'Click any cluster to preview its summary, or press Enter / double-click to drill into members.'
              )
            : t(
                'investment.worldCanvas.inspectorEntityHint',
                'Click an entity or connection to verify authority tiers, conflicting witnesses, and citations.'
              )}
        </p>
      </div>
      <dl className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">
            {t('investment.worldCanvas.visibleCardsLabel', 'Visible nodes')}
          </dt>
          <dd className="font-mono font-medium text-foreground tabular-nums">
            {page.nodes.length}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">
            {t('investment.worldCanvas.visibleLinksLabel', 'Visible connections')}
          </dt>
          <dd className="font-mono font-medium text-foreground tabular-nums">
            {page.edges.length}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">
            {t('investment.worldCanvas.contestedItemsLabel', 'Contested items')}
          </dt>
          <dd className="font-mono font-medium text-foreground tabular-nums">{contestedNodes}</dd>
        </div>
      </dl>
      {contestedNodes > 0 ? (
        <Button type="button" size="xs" variant="outline" onClick={onSelectContested}>
          <AlertTriangle className="size-3.5" />
          {t('investment.worldCanvas.inspectFirstContested', 'Inspect contested item')}
        </Button>
      ) : null}
    </aside>
  )
}
