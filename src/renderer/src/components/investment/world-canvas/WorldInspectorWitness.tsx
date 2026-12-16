import { toast } from 'sonner'
import { AlertTriangle, ChevronRight, FileText, Trash2, Undo2, X } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { adjusted } from '../../../../../shared/loupist/lens'
import { useAppStore } from '@/store'
import { statRuntimePath } from '@/runtime/files/metadata/runtime-file-metadata-client'
import {
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../../shared/file-access/cross-platform-path'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import { resolveInvestmentContextSnapshot, type InvestmentModel } from '../investment-context'
import { workspaceKey } from '../investment-state'
import { SourceLink } from '../SourceLink'
import type { WorldHit } from '../../../../../shared/loupist/world-query'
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
  scope,
  display,
  hit,
  contested = false,
  onDelete,
  deleting = false
}: {
  scope: InvestmentModel['scope']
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
      <div className="flex min-w-0 items-center gap-1.5">
        <FileText className="size-3.5 shrink-0 text-muted-foreground" />
        <WitnessTitle hit={hit} scope={scope} />
      </div>
      {hit.url && (
        <SourceLink url={hit.url} className="min-w-0 shrink">
          <span className="text-theme-accent">{hit.url}</span>
        </SourceLink>
      )}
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
        <p className="font-medium text-foreground select-text wrap-anywhere">
          <bdi>{hit.from}</bdi> ·{' '}
          <bdi className="text-muted-foreground">{hit.relation.replaceAll('_', ' ')}</bdi> ·{' '}
          <bdi>{hit.to}</bdi>
        </p>
      )}

      <blockquote
        dir="auto"
        className="border-l-2 border-callout-note/50 pl-2.5 leading-relaxed select-text whitespace-pre-wrap wrap-anywhere"
      >
        <mark className="bg-callout-note/10 text-foreground">{hit.excerpt}</mark>
      </blockquote>
      {cell && hit.rawRow?.length ? (
        <details className="group/row">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-2xs font-medium">
            <ChevronRight className="size-3.5 group-open/row:rotate-90" />
            {t('investment.worldCanvas.sourceRow', 'Source row {{row}}', { row: cell.row })}
          </summary>
          <div className="scrollbar-sleek mt-2 max-h-52 overflow-auto rounded-md border select-text">
            <table className="w-full table-fixed text-left font-mono text-2xs whitespace-pre-wrap wrap-anywhere">
              <tbody className="divide-y">
                {hit.rawRow.map(({ name, value }) => (
                  <tr key={name}>
                    <th scope="row" className="w-1/3 bg-muted px-2 py-1 font-medium">
                      <bdi>{name}</bdi>
                    </th>
                    <td className="px-2 py-1">
                      <bdi>{value}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
        {cell ? (
          <span className="font-mono select-text wrap-anywhere">
            #{cell.row} {cell.pointer || cell.label}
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

function WitnessTitle({ hit, scope }: { hit: WorldHit; scope: InvestmentModel['scope'] }) {
  const t = useTranslate()
  const root = scope.host === 'local' ? scope.chartDirectory : undefined
  const title = <bdi className="min-w-0 font-medium select-text wrap-anywhere">{hit.title}</bdi>
  if (!root || hit.url || !/\.(csv|tsv|jsonl?|md|txt|pdf|xlsx?)$/i.test(hit.title)) {
    return title
  }
  const candidate = hit.title.replaceAll('\\', '/').replace(/^\.\//, '')
  if (
    candidate
      .split('/')
      .some(
        (part) =>
          !part || part.startsWith('.') || part.trim() !== part || /[:?#%\p{Cc}\p{Cf}]/u.test(part)
      )
  ) {
    return title
  }
  const filePath = resolveRuntimePath(root, candidate)
  const relativePath = relativePathInsideRoot(root, filePath)
  if (!relativePath || relativePath !== candidate) {
    return title
  }
  const unavailable = t(
    'investment.worldCanvas.fileUnavailable',
    'Could not open this workspace file.'
  )
  async function openFile() {
    const worktreeId = scope.workspace
    try {
      const stats = await statRuntimePath(
        { target: { kind: 'local' }, worktreeId, worktreePath: root },
        filePath
      )
      const state = useAppStore.getState()
      const current = resolveInvestmentContextSnapshot(state)
      if (
        !current ||
        workspaceKey(current) !== workspaceKey(scope) ||
        current.chartDirectory !== root
      ) {
        return
      }
      if (stats.isDirectory) {
        toast.error(unavailable)
        return
      }
      state.openFile(
        {
          worktreeId,
          filePath,
          relativePath: candidate,
          language: detectLanguage(filePath),
          mode: 'edit',
          runtimeEnvironmentId: null
        },
        { preview: true }
      )
    } catch {
      toast.error(unavailable)
    }
  }
  return (
    <Button
      size="inlineText"
      variant="link-underlined"
      className="min-w-0 shrink text-left whitespace-normal"
      onClick={() => void openFile()}
    >
      <span className="text-muted-foreground">
        {t('investment.worldCanvas.matchFile', 'Find workspace file')}
      </span>
      <span className="min-w-0 font-mono">{title}</span>
    </Button>
  )
}
