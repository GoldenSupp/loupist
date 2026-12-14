import { BellRing } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { PortfolioView } from '../../../../shared/portfolio/portfolio'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import {
  buildPortfolioLedgerRows,
  computeConfirmedTotals,
  localizedPortfolioSourceLabel,
  type PortfolioGhostRow,
  type PortfolioSourceKind
} from './portfolio-ghost-diff'
import { formatExchangeCode } from './watch-display'

export function formatPortfolioQuantity(value: string, locale: string): string {
  const trimmed = value.trim()
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return trimmed
  }
  const [wholePart = ''] = trimmed.replace('-', '').split('.')
  if (wholePart.length > 12) {
    return trimmed
  }
  const numeric = Number(trimmed)
  if (!Number.isFinite(numeric)) {
    return trimmed
  }
  const fractionDigits = trimmed.includes('.') ? Math.min(4, trimmed.split('.')[1]?.length ?? 0) : 0
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits
  }).format(numeric)
}

function buildAssetSubtitle(
  _locale: string,
  market: string | null | undefined,
  currency: string | null | undefined,
  isCash: boolean | undefined,
  showCurrencyColumn: boolean
): string {
  const formattedMarket =
    market && market.trim().toUpperCase() !== 'LOCAL' ? formatExchangeCode(market) : ''
  const parts = [formattedMarket]
  if (!showCurrencyColumn && !isCash && currency?.trim()) {
    parts.push(currency.trim().toUpperCase())
  }
  return parts.filter(Boolean).join(' · ')
}

function tableGridClass(showSource: boolean, showCurrency: boolean): string {
  if (showSource && showCurrency) {
    return 'grid-cols-[minmax(0,1.6fr)_auto_auto_minmax(0,1fr)]'
  }
  if (showSource || showCurrency) {
    return 'grid-cols-[minmax(0,1.6fr)_auto_minmax(0,1fr)]'
  }
  return 'grid-cols-[minmax(0,1fr)_auto]'
}

function formatDiffText(ghost: PortfolioGhostRow, fallbackBefore?: string, locale = 'en'): string {
  const before = ghost.beforeQuantity ?? fallbackBefore
  const formattedAfter = ghost.afterQuantity
    ? formatPortfolioQuantity(ghost.afterQuantity, locale)
    : ''
  if (ghost.op === 'remove') {
    const formattedBefore = before ? formatPortfolioQuantity(before, locale) : ''
    return formattedBefore ? `${formattedBefore} → 0 ${ghost.unit}` : `→ 0 ${ghost.unit}`
  }
  if (before) {
    return `${formatPortfolioQuantity(before, locale)} → ${formattedAfter} ${ghost.unit}`
  }
  return `+${formattedAfter} ${ghost.unit}`
}

function InlineGhostDiff({
  ghost,
  fallbackBefore,
  destinationLabel,
  showDetails,
  isPrimary,
  busy,
  onSave,
  onDiscard
}: {
  ghost: PortfolioGhostRow
  fallbackBefore?: string
  destinationLabel?: string
  showDetails: boolean
  isPrimary: boolean
  busy: boolean
  onSave?: () => void
  onDiscard?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const diffText = formatDiffText(ghost, fallbackBefore, locale)
  const metaText = [
    localizedPortfolioSourceLabel(t, ghost.sourceKind),
    ghost.sourceDetail,
    showDetails ? destinationLabel : undefined
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <SecuritySurface>
      <div
        data-portfolio-ghost-row="true"
        aria-live="polite"
        className="mx-2 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/25 px-3 py-2 text-xs"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium text-foreground">
              {ghost.op === 'add'
                ? ghost.name
                : ghost.op === 'remove'
                  ? t('investment.ledger.proposedRemove', 'Remove {{name}}', { name: ghost.name })
                  : t('investment.ledger.proposedUpdate', 'Proposed change')}
            </span>
            <span className="font-mono font-medium tabular-nums text-status-warning-text">
              {diffText}
            </span>
          </div>
          {metaText ? <p className="truncate text-2xs text-muted-foreground">{metaText}</p> : null}
        </div>
        {isPrimary && onSave && onDiscard ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant={ghost.op === 'remove' ? 'destructive' : 'default'}
              disabled={busy}
              onClick={onSave}
            >
              {ghost.op === 'remove'
                ? t('investment.ledger.removeAction', 'Remove')
                : t('investment.ledger.apply', 'Apply')}
            </Button>
            <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={onDiscard}>
              {t('investment.holdingDiscard', 'Discard')}
            </Button>
          </div>
        ) : null}
      </div>
    </SecuritySurface>
  )
}

export function PortfolioLedgerTable({
  positions,
  ghostRows,
  defaultSourceKind,
  destinationLabel,
  busy = false,
  showSource = false,
  showCurrency = false,
  showDetails = false,
  showFooter = false,
  onSave,
  onDiscard
}: {
  positions: readonly PortfolioView['positions'][number][]
  ghostRows: readonly PortfolioGhostRow[]
  defaultSourceKind: PortfolioSourceKind
  destinationLabel?: string
  busy?: boolean
  showSource?: boolean
  showCurrency?: boolean
  showDetails?: boolean
  showFooter?: boolean
  onSave?: () => void
  onDiscard?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const rows = buildPortfolioLedgerRows(positions, ghostRows, defaultSourceKind)
  const totals = computeConfirmedTotals(positions)
  const primaryGhostId = ghostRows[0]?.proposalId
  const gridCols = tableGridClass(showSource, showCurrency)
  const unitSummary = [...totals.quantitiesByUnit.entries()]
    .map(([unit, sum]) => `${sum.toLocaleString(locale)} ${unit}`)
    .join(' · ')

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div
        className={`grid ${gridCols} items-center gap-3 border-b border-border bg-muted/40 px-3 py-2 text-2xs font-medium text-muted-foreground`}
      >
        <span>{t('investment.ledger.asset', 'Asset')}</span>
        {showSource ? <span>{t('investment.ledger.source', 'Source')}</span> : null}
        {showCurrency ? <span>{t('investment.ledger.currency', 'Currency')}</span> : null}
        <span className="text-right">{t('investment.ledger.quantity', 'Quantity')}</span>
      </div>

      <div className="divide-y divide-border">
        {rows.length === 0 ? (
          <p className="px-3 py-5 text-center text-xs text-muted-foreground">
            {t('investment.savedEmpty', 'No saved holdings yet.')}
          </p>
        ) : (
          rows.map((entry) => {
            if (entry.kind === 'ghost-add') {
              const { ghost } = entry
              return (
                <div key={ghost.proposalId} className="pt-2">
                  <InlineGhostDiff
                    ghost={ghost}
                    destinationLabel={destinationLabel}
                    showDetails={showDetails}
                    isPrimary={ghost.proposalId === primaryGhostId}
                    busy={busy}
                    onSave={onSave}
                    onDiscard={onDiscard}
                  />
                </div>
              )
            }

            const { position, sourceKind, pendingGhost } = entry
            const { holding } = position
            const subtitle = buildAssetSubtitle(
              locale,
              holding.market,
              holding.currency,
              holding.isCash,
              showCurrency
            )
            return (
              <div key={holding.positionId}>
                <div className={`grid ${gridCols} items-center gap-3 px-3 py-2.5 text-xs`}>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{holding.name}</p>
                    {subtitle ? (
                      <p className="truncate text-2xs text-muted-foreground">{subtitle}</p>
                    ) : null}
                  </div>
                  {showSource ? (
                    <Badge variant="outline">{localizedPortfolioSourceLabel(t, sourceKind)}</Badge>
                  ) : null}
                  {showCurrency ? (
                    <span className="font-mono text-2xs text-muted-foreground">
                      {holding.currency?.trim().toUpperCase() || '—'}
                    </span>
                  ) : null}
                  <div className="text-right font-mono tabular-nums text-foreground">
                    {formatPortfolioQuantity(holding.quantity.value, locale)} {holding.unit}
                  </div>
                </div>

                {pendingGhost ? (
                  <InlineGhostDiff
                    ghost={pendingGhost}
                    fallbackBefore={holding.quantity.value}
                    destinationLabel={destinationLabel}
                    showDetails={showDetails}
                    isPrimary={pendingGhost.proposalId === primaryGhostId}
                    busy={busy}
                    onSave={onSave}
                    onDiscard={onDiscard}
                  />
                ) : null}
              </div>
            )
          })
        )}
      </div>

      {showFooter && totals.positionCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-3 py-2 text-2xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            {t('investment.ledger.positionsCount', '{{count}} positions', {
              count: totals.positionCount
            })}
            {unitSummary ? ` · ${unitSummary}` : ''}
          </span>
        </div>
      ) : null}
    </div>
  )
}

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
      <div className="flex items-center gap-2 font-medium text-foreground">
        <BellRing className="size-3.5 text-muted-foreground" />
        <span>{t('investment.alertRule.title', 'Close alert')}</span>
        <Badge variant="outline">
          {alertEnabled
            ? t('investment.alertRule.enabled', 'On')
            : t('investment.alertRule.disabled', 'Off')}
        </Badge>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {onToggleAlert ? (
          <Button type="button" size="xs" variant="outline" onClick={onToggleAlert}>
            {alertEnabled
              ? t('holdingRule.pause', 'Pause')
              : t('investment.alertRule.enable', 'Enable')}
          </Button>
        ) : null}
        <Button type="button" size="xs" variant="ghost" onClick={() => openAutomationsPage()}>
          {t('investment.alertRule.manage', 'Open Automations')}
        </Button>
      </div>
    </section>
  )
}
