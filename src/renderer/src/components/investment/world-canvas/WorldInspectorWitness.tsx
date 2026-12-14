import { AlertTriangle, FileText } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { adjusted } from '../../../../../shared/loupist/lens'
import type { WorldHit } from '../../../../../shared/loupist/world-query'
import { Badge } from '../../ui/badge'
import {
  authorityBadgeVariant,
  classifyOriginTaint,
  formatAuthorityLabel,
  formatObservationAmount,
  formatObservationPeriod
} from './world-authority'

export function WorldInspectorWitness({
  hit,
  contested = false
}: {
  hit: WorldHit
  contested?: boolean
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
        {formattedDate ? (
          <span className="font-mono text-2xs text-muted-foreground tabular-nums">
            {formattedDate}
          </span>
        ) : null}
      </div>

      {amountText ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-semibold text-foreground tabular-nums">{amountText}</span>
          {periodText ? (
            <span className="font-mono text-2xs text-muted-foreground">{periodText}</span>
          ) : null}
        </div>
      ) : (
        <p className="font-medium text-foreground">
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
        <span className="ml-auto font-mono" title={hit.citation.revisionId}>
          {revisionShort}
        </span>
      </div>
    </article>
  )
}
