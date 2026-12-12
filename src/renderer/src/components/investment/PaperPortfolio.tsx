import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { SecuritySurface } from '../ui/security-surface'
import { PAPER_POSITION_LIMIT, type PaperEntry } from '../../../../shared/portfolio/desktop'
import type { PortfolioView } from '../../../../shared/portfolio/portfolio'
import type { InvestmentModel } from './investment-context'
import { PortfolioReadout } from './PortfolioReadout'
import {
  openPaperSession,
  type PaperPane,
  type PaperSession,
  type PaperState
} from './paper-session'

export type { PaperPane }

export function PaperPortfolio({
  model,
  pane,
  cancel
}: {
  model: InvestmentModel
  pane: PaperPane
  cancel: () => void
}) {
  const t = useTranslate()
  const [state, setState] = useState<PaperState | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const stop = useRef<(() => void) | null>(null)
  useLayoutEffect(
    () => () => {
      stop.current?.()
      stop.current = null
    },
    []
  )
  const sessions = model.sessions.filter(
    ({ id }) => model.scope.kind === 'project' || id === model.scope.agent?.chatSessionId
  )
  const live = state && typeof state === 'object' ? state : null

  return (
    <SecuritySurface>
      <section
        className="min-w-0 space-y-3 rounded-lg border p-3"
        onKeyDown={(event) => {
          if (
            event.key === 'Escape' &&
            !event.defaultPrevented &&
            !isImeOwnedKeyboardEvent(event) &&
            !live
          ) {
            event.stopPropagation()
            event.preventDefault()
            if (!event.repeat) {
              cancel()
            }
          }
        }}
      >
        <h2 tabIndex={-1} ref={heading} className="font-medium">
          {t('investment.paperBook', 'Private paper holdings')}
        </h2>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.paperScope',
            'Use a local chat visible beside this panel to review manual entries. Nothing is sent to chat or a broker. Leaving this panel or losing access clears all entries.'
          )}
        </p>
        {live ? (
          <OpenBook model={model} session={live.session} busy={live.busy} />
        ) : state === 'opening' ? (
          <p role="status">{t('investment.paperChecking', 'Checking conversation access…')}</p>
        ) : (
          <>
            {state === 'unavailable' && (
              <p role="status">
                {t(
                  'investment.paperDenied',
                  'Paper holdings unavailable. Check that you own the chat and both panes are visible, then try again.'
                )}
              </p>
            )}
            {!sessions.length && (
              <p>
                {t(
                  'investment.noSessions',
                  'Open a chat in this workspace from the tab bar, then return here.'
                )}
              </p>
            )}
            {sessions.map(({ id, label }) => (
              <Button
                key={id}
                type="button"
                className="max-w-full"
                size="sm"
                variant="outline"
                onClick={() => {
                  heading.current?.focus({ preventScroll: true })
                  stop.current?.()
                  stop.current = openPaperSession(model, pane, id, setState)
                }}
              >
                <span className="truncate">
                  {t('investment.paperAllow', 'Allow local review for {{name}}', { name: label })}
                </span>
              </Button>
            ))}
          </>
        )}
        <Button variant="ghost" type="button" size="sm" onClick={cancel}>
          {live
            ? t('investment.endPaper', 'End and clear paper holdings')
            : t('investment.cancel', 'Cancel')}
        </Button>
      </section>
    </SecuritySurface>
  )
}

function OpenBook({
  model,
  session,
  busy
}: {
  model: InvestmentModel
  session: PaperSession
  busy: boolean
}) {
  const t = useTranslate()
  const { source } = session
  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)
  const label = model.sessions.find(({ id }) => id === source.current.sessionId)?.label
  if (!snapshot || !label) {
    return null
  }
  return (
    <>
      <p className="text-xs text-muted-foreground">
        <bdi>{label}</bdi>
      </p>
      <PortfolioReadout model={model} input={source} target={source.current.sessionId} />
      {!snapshot.proposal && (
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <EntryForm view={snapshot.view} review={session.review} />
          {snapshot.view.head && (
            <Button size="sm" type="button" variant="ghost" onClick={session.read}>
              {t('investment.paperRead', 'Refresh confirmed holdings')}
            </Button>
          )}
        </fieldset>
      )}
    </>
  )
}

export function EntryForm({
  view,
  review,
  remove
}: {
  view: PortfolioView
  review: (entry: PaperEntry) => void
  remove?: (id: string) => void
}) {
  const t = useTranslate()
  const blank = { name: '', unit: '', quantity: '' }
  const [entry, setEntry] = useState<PaperEntry>(blank)
  const { name, unit, quantity, replaceId } = entry
  const full = !replaceId && view.positions.length >= PAPER_POSITION_LIMIT
  const valid =
    /^-?[0-9]+(?:\.[0-9]+)?$/.test(quantity) && quantity.replace(/[-.]/g, '').length <= 128
  const named = [name, unit].every(
    (v) => v.trim() && v.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(v)
  )
  return (
    <form
      autoComplete="off"
      className="grid min-w-0 grid-cols-1 gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!full && valid && named) {
          review({ ...entry, name: name.trim(), unit: unit.trim() })
        }
      }}
    >
      {view.positions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={!replaceId}
            onClick={() => setEntry(blank)}
          >
            {t('investment.paperNew', 'New row')}
          </Button>
          {view.positions.map(({ holding }, index) => (
            <Button
              type="button"
              size="sm"
              variant="outline"
              key={holding.positionId}
              aria-pressed={replaceId === holding.positionId}
              onClick={() =>
                setEntry({
                  replaceId: holding.positionId,
                  name: holding.name,
                  quantity: holding.quantity.value,
                  unit: holding.unit
                })
              }
            >
              {remove
                ? t('investment.editSavedRow', 'Edit or remove row {{number}}', {
                    number: index + 1
                  })
                : t('investment.paperCorrect', 'Correct row {{number}}', { number: index + 1 })}
            </Button>
          ))}
        </div>
      )}
      <label className="space-y-2">
        {t('investment.asset', 'Asset or symbol')}
        <Input
          maxLength={160}
          required
          value={name}
          onChange={(e) => setEntry({ ...entry, name: e.target.value })}
        />
      </label>
      <label className="space-y-2">
        {t('investment.paperQuantity', 'Current quantity')}
        <Input
          dir="ltr"
          maxLength={130}
          required
          value={quantity}
          aria-invalid={!!quantity && !valid}
          onChange={(e) => setEntry({ ...entry, quantity: e.target.value })}
        />
        {quantity && !valid && (
          <span className="text-xs text-muted-foreground">
            {t(
              'investment.paperDecimal',
              'Use up to 128 digits and a decimal point, without separators.'
            )}
          </span>
        )}
      </label>
      <label className="space-y-2">
        {t('investment.paperUnit', 'Unit')}
        <Input
          maxLength={160}
          required
          value={unit}
          onChange={(e) => setEntry({ ...entry, unit: e.target.value })}
        />
      </label>
      {full && (
        <p role="status">
          {t('investment.paperFull', 'This session is full. Choose an existing row to correct it.')}
        </p>
      )}
      <Button
        type="submit"
        size="sm"
        className="justify-self-start"
        disabled={full || !named || !valid}
      >
        {t('investment.holdingReview', 'Review current holding')}
      </Button>
      {remove && replaceId && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="justify-self-start"
          onClick={() => remove(replaceId)}
        >
          {t('investment.reviewRemoval', 'Review removal')}
        </Button>
      )}
    </form>
  )
}
