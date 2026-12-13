import { BellRing } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { PortfolioView } from '../../../../shared/portfolio/portfolio'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import {
  PORTFOLIO_SOURCE_LABELS,
  buildPortfolioLedgerRows,
  computeConfirmedTotals,
  type PortfolioGhostRow,
  type PortfolioSourceKind
} from './portfolio-ghost-diff'

export function PortfolioLedgerTable({
  positions,
  ghostRows,
  defaultSourceKind,
  destinationLabel,
  busy = false,
  onSave,
  onDiscard
}: {
  positions: readonly PortfolioView['positions'][number][]
  ghostRows: readonly PortfolioGhostRow[]
  defaultSourceKind: PortfolioSourceKind
  destinationLabel?: string
  busy?: boolean
  onSave?: () => void
  onDiscard?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const rows = buildPortfolioLedgerRows(positions, ghostRows, defaultSourceKind)
  const totals = computeConfirmedTotals(positions)
  const primaryGhost = ghostRows[0]
  const unitSummary = [...totals.quantitiesByUnit.entries()]
    .map(([unit, sum]) => `${sum.toLocaleString(locale)} ${unit}`)
    .join(' · ')

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-md border border-border bg-card">
        <div className="grid grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-muted/50 px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          <span>{t('investment.ledger.asset', 'Asset')}</span>
          <span>{t('investment.ledger.source', 'Source')}</span>
          <span className="text-right">{t('investment.ledger.quantity', 'Quantity')}</span>
          <span className="text-right">{t('investment.ledger.status', 'Status')}</span>
        </div>

        <div className="divide-y divide-border">
          {rows.length === 0 ? (
            <p className="px-3 py-4 text-xs text-muted-foreground">
              {t('investment.savedEmpty', 'No saved holdings yet.')}
            </p>
          ) : (
            rows.map((entry) => {
              if (entry.kind === 'ghost-add') {
                const { ghost } = entry
                return (
                  <div
                    key={ghost.proposalId}
                    data-portfolio-ghost-row="true"
                    className="grid grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)_auto] items-center gap-3 border border-dashed border-status-warning-border bg-status-warning-background/30 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{ghost.name}</p>
                      <p className="truncate text-2xs text-muted-foreground">
                        {[
                          ghost.market ?? 'Market unspecified',
                          ghost.currency ?? 'Currency unspecified'
                        ].join(' · ')}
                      </p>
                    </div>
                    <Badge variant="outline">{PORTFOLIO_SOURCE_LABELS[ghost.sourceKind]}</Badge>
                    <div className="text-right font-mono tabular-nums text-status-warning-text">
                      +{ghost.afterQuantity} {ghost.unit}
                    </div>
                    <Badge variant="secondary">{t('investment.ledger.proposed', 'Proposed')}</Badge>
                  </div>
                )
              }

              const { position, sourceKind, pendingGhost } = entry
              const { holding } = position
              return (
                <div key={holding.positionId}>
                  <div className="grid grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{holding.name}</p>
                      <p className="truncate text-2xs text-muted-foreground">
                        {[
                          holding.market ?? t('investment.unknownMarket', 'Market unspecified'),
                          holding.currency ??
                            t('investment.unknownCurrency', 'Currency unspecified')
                        ].join(' · ')}
                      </p>
                    </div>
                    <Badge variant="outline">{PORTFOLIO_SOURCE_LABELS[sourceKind]}</Badge>
                    <div className="text-right font-mono tabular-nums text-foreground">
                      {holding.quantity.value} {holding.unit}
                    </div>
                    <Badge variant="secondary">
                      {t('investment.ledger.confirmed', 'Confirmed')}
                    </Badge>
                  </div>

                  {pendingGhost ? (
                    <div
                      data-portfolio-ghost-row="true"
                      className="mx-2 mb-2 grid grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/30 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {pendingGhost.op === 'remove'
                            ? t('investment.ledger.proposedRemove', 'Proposed removal')
                            : t('investment.ledger.proposedEdit', 'Proposed adjustment')}
                        </p>
                        <p className="truncate text-2xs text-muted-foreground">
                          {pendingGhost.sourceDetail}
                        </p>
                      </div>
                      <Badge variant="outline">
                        {PORTFOLIO_SOURCE_LABELS[pendingGhost.sourceKind]}
                      </Badge>
                      <div className="text-right font-mono tabular-nums text-status-warning-text">
                        {pendingGhost.op === 'remove'
                          ? `${pendingGhost.beforeQuantity ?? holding.quantity.value} → 0 ${pendingGhost.unit}`
                          : `${pendingGhost.beforeQuantity ?? holding.quantity.value} → ${pendingGhost.afterQuantity ?? ''} ${pendingGhost.unit}`}
                      </div>
                      <Badge variant="secondary">
                        {t('investment.ledger.proposed', 'Proposed')}
                      </Badge>
                    </div>
                  ) : null}
                </div>
              )
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/30 px-3 py-2 text-2xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            {t('investment.ledger.confirmedTotal', 'Confirmed: {{count}} positions', {
              count: totals.positionCount
            })}
            {unitSummary ? ` · ${unitSummary}` : ''}
          </span>
          {ghostRows.length > 0 ? (
            <span>
              {t(
                'investment.ledger.excludedNote',
                'Proposed ghost rows are excluded from confirmed totals & exports until saved.'
              )}
            </span>
          ) : null}
        </div>
      </div>

      {primaryGhost && onSave && onDiscard ? (
        <SecuritySurface>
          <section
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3"
          >
            <div className="min-w-0 space-y-0.5 text-xs">
              <p className="font-medium text-foreground">
                {primaryGhost.name} ·{' '}
                <span className="font-mono tabular-nums">
                  {primaryGhost.op === 'remove'
                    ? `${primaryGhost.beforeQuantity ?? ''} → 0 ${primaryGhost.unit}`
                    : primaryGhost.beforeQuantity
                      ? `${primaryGhost.beforeQuantity} → ${primaryGhost.afterQuantity ?? ''} ${primaryGhost.unit}`
                      : `+${primaryGhost.afterQuantity ?? ''} ${primaryGhost.unit}`}
                </span>
                {destinationLabel ? ` · ${destinationLabel}` : ''}
              </p>
              <p className="text-muted-foreground">
                {PORTFOLIO_SOURCE_LABELS[primaryGhost.sourceKind]} · {primaryGhost.sourceDetail}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={primaryGhost.op === 'remove' ? 'destructive' : 'default'}
                disabled={busy}
                onClick={onSave}
              >
                {primaryGhost.op === 'remove'
                  ? t('investment.deleteLocally', 'Remove from this portfolio')
                  : t('investment.saveHolding', 'Save holding')}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onDiscard}>
                {t('investment.holdingDiscard', 'Discard')}
              </Button>
            </div>
          </section>
        </SecuritySurface>
      ) : null}
    </div>
  )
}

/** Separate automation card so saving a holding never implicitly enables or modifies an alert rule. */
export function PortfolioAlertSeparationCard({
  alertEnabled,
  onToggleAlert
}: {
  alertEnabled?: boolean
  onToggleAlert?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-xs">
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <BellRing className="size-3.5 text-muted-foreground" />
          <span>{t('investment.alertRule.title', 'Close alert rule')}</span>
          <Badge variant="outline">
            {alertEnabled
              ? t('investment.alertRule.enabled', 'Armed')
              : t('investment.alertRule.disabled', 'Off')}
          </Badge>
        </div>
        <p className="text-muted-foreground">
          {t(
            'investment.alertRule.separateNote',
            'Separate authority from saving holdings. Alerts never place orders or transmit positions.'
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onToggleAlert ? (
          <Button type="button" size="sm" variant="outline" onClick={onToggleAlert}>
            {alertEnabled
              ? t('holdingRule.pause', 'Pause')
              : t('investment.alertRule.enable', 'Enable alert')}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" onClick={() => openAutomationsPage()}>
          {t('investment.alertRule.manage', 'Manage alerts')}
        </Button>
      </div>
    </section>
  )
}
