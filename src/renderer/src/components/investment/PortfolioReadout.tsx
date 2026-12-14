import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Badge } from '../ui/badge'
import type { InvestmentModel } from './investment-context'
import { useConversationHolding } from './ConversationHolding'
import { PortfolioLedgerTable } from './PortfolioLedgerTable'
import {
  conversationProposalToGhostRow,
  localizedPortfolioSourceLabel,
  resolvePortfolioSourceKind,
  type PortfolioGhostRow
} from './portfolio-ghost-diff'
import type { ConversationPortfolio } from '../../../../shared/portfolio/conversation'
import { usePanePortfolio } from './portfolio-source'
import { canDisplayPortfolio, type PortfolioInput, type PortfolioReport } from './portfolio-input'

export function PortfolioReadout({
  input: provided,
  paneTabId,
  model,
  target,
  showSource = false,
  showCurrency = false,
  showDetails = false,
  hideEmpty = false
}: {
  input?: PortfolioInput | null
  paneTabId?: string
  model: InvestmentModel
  target: string | null
  showSource?: boolean
  showCurrency?: boolean
  showDetails?: boolean
  hideEmpty?: boolean
}) {
  const scoped = usePanePortfolio(paneTabId)
  const input = provided ?? scoped
  return input && 'getSnapshot' in input ? (
    <ConversationReadout
      key={input.current.grantId}
      source={input}
      model={model}
      target={target}
      showSource={showSource}
      showCurrency={showCurrency}
      showDetails={showDetails}
      hideEmpty={hideEmpty}
    />
  ) : (
    <Report
      input={input}
      model={model}
      target={target}
      showSource={showSource}
      showCurrency={showCurrency}
      showDetails={showDetails}
      hideEmpty={hideEmpty}
    />
  )
}

function ConversationReadout({
  source,
  model,
  target,
  showSource = false,
  showCurrency = false,
  showDetails = false,
  hideEmpty = false
}: {
  source: ConversationPortfolio
  model: InvestmentModel
  target: string | null
  showSource?: boolean
  showCurrency?: boolean
  showDetails?: boolean
  hideEmpty?: boolean
}) {
  const t = useTranslate()
  const status = useRef<HTMLParagraphElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const result = useConversationHolding(model, source, target)
  const session = model.sessions.find((item) => item.id === source.current.sessionId)
  const reviewingManual = source.current.sourceId === 'local-entry' && !!result?.proposal
  const proposal = result?.proposal ?? null
  const decide = result?.decide
  const handleDiscard = useCallback((): void => {
    decide?.('discard')
    status.current?.focus()
  }, [decide])
  useLayoutEffect(() => {
    if (reviewingManual) {
      status.current?.focus()
    }
  }, [reviewingManual])
  useEffect(() => {
    const node = containerRef.current
    const pane = node?.closest<HTMLElement>('section[tabindex="-1"][aria-label]')
    if (!node || !pane || !proposal) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        !(
          event.target === pane ||
          event.target === status.current ||
          (event.target instanceof Node && node.contains(event.target))
        )
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        handleDiscard()
      }
    }
    pane.addEventListener('keydown', onKeyDown)
    return () => pane.removeEventListener('keydown', onKeyDown)
  }, [handleDiscard, proposal])
  if (!result || !session) {
    return <Report model={model} target={target} hideEmpty={hideEmpty} />
  }
  const { view, outcome } = result
  const input: PortfolioReport = {
    current: source.current,
    agent: source.agent,
    signal: source.signal,
    sourceLabel:
      source.current.sourceId === 'local-entry' ? t('investment.manualSource', 'Manual entry') : '',
    view
  }
  const handleSave = (): void => {
    result.decide('confirm')
    status.current?.focus()
  }
  const ghostRows: PortfolioGhostRow[] = proposal
    ? [conversationProposalToGhostRow(proposal, view.positions, 'chat')]
    : []
  return (
    <div ref={containerRef} className="space-y-3">
      {view.head ? (
        <Report
          model={model}
          target={target}
          input={input}
          ghostRows={ghostRows}
          destinationLabel={session.label}
          showSource={showSource}
          showCurrency={showCurrency}
          showDetails={showDetails}
          hideEmpty={hideEmpty}
          onSave={proposal ? handleSave : undefined}
          onDiscard={proposal ? handleDiscard : undefined}
        />
      ) : proposal ? (
        <PortfolioLedgerTable
          positions={[]}
          ghostRows={ghostRows}
          defaultSourceKind={resolvePortfolioSourceKind(view.scope)}
          destinationLabel={session.label}
          showSource={showSource}
          showCurrency={showCurrency}
          showDetails={showDetails}
          onSave={handleSave}
          onDiscard={handleDiscard}
        />
      ) : (
        <Report model={model} target={target} hideEmpty={hideEmpty} />
      )}
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        className="text-settings-detail text-muted-foreground"
      >
        {outcome === 'confirmed'
          ? t('investment.holdingConfirmed', 'Holding updated in this window.')
          : outcome === 'discarded'
            ? t('investment.holdingDiscarded', 'Holding discarded.')
            : outcome === 'rejected'
              ? t(
                  'investment.holdingRejected',
                  'Could not apply this holding. Request a new review.'
                )
              : !view.head && !proposal
                ? t('investment.holdingWaiting', 'No current holding to review.')
                : null}
      </p>
    </div>
  )
}

const EMPTY_GHOST_ROWS: readonly PortfolioGhostRow[] = []

function Report({
  input,
  model,
  target,
  ghostRows = EMPTY_GHOST_ROWS,
  destinationLabel,
  showSource = false,
  showCurrency = false,
  showDetails = false,
  hideEmpty = false,
  onSave,
  onDiscard
}: {
  input?: PortfolioReport | null
  model: InvestmentModel
  target: string | null
  ghostRows?: readonly PortfolioGhostRow[]
  destinationLabel?: string
  showSource?: boolean
  showCurrency?: boolean
  showDetails?: boolean
  hideEmpty?: boolean
  onSave?: () => void
  onDiscard?: () => void
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const signal = input?.signal
  const revoked = useSyncExternalStore(
    (notify) => {
      signal?.addEventListener('abort', notify)
      return () => signal?.removeEventListener('abort', notify)
    },
    () => !signal || signal.aborted
  )
  const visible = useAppStore((state) => !!input && canDisplayPortfolio(state, model.scope, input))
  if (!visible || revoked || !input?.view?.head) {
    if (hideEmpty) {
      return null
    }
    return (
      <p className="text-xs text-muted-foreground">
        {t('investment.noPortfolio', 'No portfolio connected yet.')}
      </p>
    )
  }

  const { head, positions, scope } = input.view
  const sourceKind = resolvePortfolioSourceKind(scope)
  if (
    (target !== null && target !== scope.sessionId) ||
    (model.active?.contentType === 'agent-session' && model.active.entityId !== scope.sessionId)
  ) {
    return <p>{t('investment.hiddenPortfolio', 'Portfolio hidden for this conversation.')}</p>
  }

  const saved = scope.origin === 'conversation' && scope.sourceId === 'saved-manual'
  const origin = saved
    ? t('investment.savedOrigin', 'Manual portfolio')
    : scope.origin === 'conversation'
      ? t('investment.conversationSource', 'Conversation')
      : t('investment.toolSource', 'Connected feed')
  const label = input.sourceLabel.trim()
  const showLabel =
    label && ![scope.accountId, scope.grantId].some((id) => id && label.includes(id))
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const asOf = (us: number) =>
    t('investment.asOf', 'As of {{time}}', { time: dates.format(Math.floor(us / 1000)) })
  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-medium">
            <bdi>{showLabel ? label : origin}</bdi>
          </h2>
          {showDetails ? (
            <>
              <Badge variant="outline">{localizedPortfolioSourceLabel(t, sourceKind)}</Badge>
              <Badge variant="secondary">
                {saved
                  ? t('investment.localSaved', 'Saved')
                  : scope.mode === 'paper'
                    ? t('investment.paperMode', 'Paper')
                    : t('investment.liveMode', 'Live')}
              </Badge>
              {!saved && scope.sourceId !== 'local-entry' && (
                <Badge variant="outline">{t('investment.readOnly', 'Read-only')}</Badge>
              )}
            </>
          ) : null}
        </div>
        {showDetails ? (
          <p className="text-2xs text-muted-foreground">
            {showLabel && <>{origin} · </>}
            {asOf(head.observedUs)}
          </p>
        ) : null}
      </header>
      {positions.length === 0 && ghostRows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t('investment.noPositions', 'No holdings yet.')}
        </p>
      ) : (
        <PortfolioLedgerTable
          positions={positions}
          ghostRows={ghostRows}
          defaultSourceKind={sourceKind}
          destinationLabel={destinationLabel}
          showSource={showSource}
          showCurrency={showCurrency}
          showDetails={showDetails}
          showFooter={!showDetails}
          onSave={onSave}
          onDiscard={onDiscard}
        />
      )}
    </div>
  )
}
