import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import type { InvestmentModel } from './investment-context'
import { EntryForm, type PaperPane } from './PaperPortfolio'
import { PortfolioSource } from './portfolio-source'
import { PortfolioLedgerTable } from './PortfolioLedgerTable'
import { savedReviewToGhostRow } from './portfolio-ghost-diff'
import { openSavedSession, type SavedState } from './saved-session'
import { SessionChoices } from './SessionChoices'

export function SavedPortfolio({
  model,
  pane,
  cancel
}: {
  model: InvestmentModel
  pane: PaperPane
  cancel: () => void
}) {
  const t = useTranslate()
  const [state, setState] = useState<SavedState | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => stop.current?.(), [])
  const sessions = model.sessions.filter(
    ({ id }) => model.scope.kind === 'project' || id === model.scope.agent?.chatSessionId
  )
  return (
    <SecuritySurface>
      <section className="min-w-0 space-y-3 rounded-lg border p-3">
        <h2 className="font-medium">{t('investment.savedHeading', 'Saved holdings')}</h2>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.savedScope',
            'Choose your local chat in the adjacent pane to open this portfolio. Confirmed entries stay in this profile after restart. Chat drafts and paper holdings stay separate.'
          )}
        </p>
        {state === 'opening' ? (
          <p role="status">{t('investment.paperChecking', 'Checking conversation access…')}</p>
        ) : state && state !== 'unavailable' ? (
          <OpenSaved model={model} state={state} />
        ) : (
          <>
            {state === 'unavailable' && (
              <p role="alert">
                {t(
                  'investment.savedUnavailable',
                  'Access ended or the change could not be verified. Reopen the portfolio to check saved rows before retrying.'
                )}
              </p>
            )}
            <SessionChoices
              sessions={sessions}
              choose={(id) => {
                stop.current?.()
                stop.current = openSavedSession(model, pane, id, setState)
              }}
              cancel={cancel}
            />
          </>
        )}
        {state && state !== 'unavailable' && (
          <Button size="sm" variant="ghost" onClick={cancel}>
            {t('investment.savedEnd', 'Close and revoke access')}
          </Button>
        )}
      </section>
    </SecuritySurface>
  )
}

function OpenSaved({ state }: { model: InvestmentModel; state: Exclude<SavedState, string> }) {
  const t = useTranslate()
  const { source, reply, busy, committed, send } = state
  const { view, review, destination, references } = reply
  const { grantId, kind } = source.current
  const revision = view.head?.revision ?? 0
  const destinationLabel = `${destination.profile} · ${destination.owner}`
  return (
    <>
      <p className="font-medium">
        {t('investment.localProfile', 'Local profile')} · <bdi>{destination.profile}</bdi>
        <br />
        {kind === 'project'
          ? t('investment.savedProject', 'Project')
          : t('investment.savedBot', 'Bot')}{' '}
        · <bdi>{destination.owner}</bdi>
      </p>
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'investment.savedLimits',
          'Enter your quantity and unit. A public reference is optional. Currency, price, cost basis and gains remain unknown. Nothing is sent to chat or a broker.'
        )}
      </p>
      {view.head || review ? (
        <PortfolioSource.Provider value={source}>
          <PortfolioLedgerTable
            positions={view.positions}
            ghostRows={review ? [savedReviewToGhostRow(review, 'saved', destinationLabel)] : []}
            defaultSourceKind="saved"
            destinationLabel={destinationLabel}
            busy={busy}
            onSave={
              review
                ? () => send({ action: 'confirm', grantId, reviewId: review.reviewId })
                : undefined
            }
            onDiscard={
              review
                ? () => send({ action: 'discard', grantId, reviewId: review.reviewId })
                : undefined
            }
          />
        </PortfolioSource.Provider>
      ) : (
        <p>{t('investment.savedEmpty', 'No saved holdings yet.')}</p>
      )}
      {references.map(({ positionId, selection }) => (
        <p className="text-xs text-muted-foreground" key={positionId}>
          {t(
            'investment.savedReference',
            'Row {{number}} · Saved reference only · Current status unknown',
            { number: 1 + view.positions.findIndex((p) => p.holding.positionId === positionId) }
          )}
          {' · '}
          <bdi>
            {t('investment.openFigi', 'OpenFIGI')} · {selection.name} · {selection.id} ·{' '}
            {selection.market} · {selection.revision}
          </bdi>
        </p>
      ))}
      <p role="status">{committed && t('investment.savedDone', 'Changes saved locally.')}</p>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {review ? (
          review.after ? (
            <section className="space-y-2 rounded-lg border p-3" aria-live="polite">
              {review.selected ? (
                <p className="text-xs">
                  <bdi>
                    {t('investment.openFigi', 'OpenFIGI')} · {review.selected.selection.name} ·{' '}
                    {review.selected.selection.id} · {review.selected.selection.market} ·{' '}
                    {review.selected.selection.revision}
                  </bdi>
                </p>
              ) : (
                <>
                  {review.before &&
                    references.some((r) => r.positionId === review.before?.positionId) && (
                      <p className="text-xs text-muted-foreground">
                        {t(
                          'investment.referenceReplaced',
                          'Saving without a new reference removes the previous reference.'
                        )}
                      </p>
                    )}
                  {review.choices ? (
                    review.choices.length ? (
                      <div className="flex flex-wrap gap-2">
                        {review.choices.map(({ rowId, selection }) => (
                          <Button
                            key={rowId}
                            className="h-auto max-w-full whitespace-normal"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              send({
                                action: 'choose',
                                grantId,
                                reviewId: review.reviewId,
                                rowId,
                                revision: selection.revision
                              })
                            }
                          >
                            {t('investment.confirmReference', 'Confirm reference')} ·{' '}
                            <bdi>
                              {t('investment.openFigi', 'OpenFIGI')} · {selection.name} ·{' '}
                              {selection.id} · {selection.market}
                            </bdi>
                          </Button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {t('investment.noFreshAsset', 'No current saved references for this chat.')}
                      </p>
                    )
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        send({ action: 'choices', grantId, reviewId: review.reviewId })
                      }
                    >
                      {t('investment.optionalReference', 'Choose a saved Watchlist reference')}
                    </Button>
                  )}
                </>
              )}
            </section>
          ) : null
        ) : (
          <EntryForm
            view={view}
            review={(entry) => send({ action: 'review', grantId, revision, entry })}
            remove={(positionId) => send({ action: 'remove', grantId, revision, positionId })}
          />
        )}
      </fieldset>
    </>
  )
}
