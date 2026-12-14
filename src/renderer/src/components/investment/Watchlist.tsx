import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import type { InvestmentModel } from './investment-context'
import { SessionChoices } from './SessionChoices'
import { WatchEditor } from './WatchEditor'
import { connectWatch } from './watch-target'
import type { WatchState } from './watch-session'
import { useProjectWatch } from './use-project-watch'

export function Watchlist({ model }: { model: InvestmentModel }) {
  const t = useTranslate()
  const [temporary, setState] = useState<WatchState | 'choose' | null>(null)
  const project = useProjectWatch(model.scope)
  const state = project ?? temporary
  const stop = useRef<(() => void) | undefined>(undefined)
  const trigger = useRef<HTMLButtonElement>(null)
  const api =
    model.scope.host === 'local' && Object.hasOwn(window.api ?? {}, 'assets')
      ? window.api.assets
      : undefined
  const persistent = project !== null
  const saved = state && typeof state === 'object' ? state : undefined
  const sessions = model.sessions.filter(
    ({ id }) => model.scope.kind === 'project' || id === model.scope.agent?.chatSessionId
  )

  useLayoutEffect(() => {
    function clear() {
      stop.current?.()
      stop.current = undefined
    }
    window.addEventListener('pagehide', clear)
    return () => {
      window.removeEventListener('pagehide', clear)
      clear()
    }
  }, [])

  function close() {
    stop.current?.()
    stop.current = undefined
    setState(null)
    trigger.current?.focus()
  }

  const switching = state === 'choose' || state === 'opening'
  const showBanner = !persistent || state === 'denied' || state === 'opening'

  return (
    <div className="space-y-4 wrap-anywhere">
      {showBanner ? (
        <SecuritySurface>
          <section className="min-w-0 space-y-2 rounded-lg border border-border bg-card p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {saved
                  ? sessions.find((item) => item.id === saved.session.sessionId)?.label ||
                    model.scope.title
                  : persistent
                    ? state === 'denied'
                      ? t(
                          'investment.unavailable',
                          'This view is unavailable in the current workspace.'
                        )
                      : t('investment.watchOpening', 'Loading watchlist…')
                    : t('investment.temporaryWatch', 'Temporary watchlist · this window only')}
              </span>
              {api && !persistent ? (
                <Button
                  ref={trigger}
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (saved || switching) {
                      close()
                    } else {
                      setState('choose')
                    }
                  }}
                >
                  {saved
                    ? t('investment.closeSaved', 'Close saved list')
                    : switching
                      ? t('investment.cancel', 'Cancel')
                      : t('investment.openSaved', 'Link to conversation')}
                </Button>
              ) : null}
            </div>
            {api && !persistent && state === 'choose' ? (
              <SessionChoices
                sessions={sessions}
                choose={(id) => {
                  trigger.current?.focus()
                  stop.current?.()
                  stop.current = connectWatch(model, api, id, setState)
                }}
                cancel={close}
              />
            ) : null}
            {api && !persistent && state === 'opening' ? (
              <p role="status" className="text-muted-foreground">
                {t('investment.watchOpening', 'Loading watchlist…')}
              </p>
            ) : null}
            {api && !persistent && state === 'denied' ? (
              <p role="alert" className="text-destructive">
                {t(
                  'investment.watchDenied',
                  'Could not open saved list. Check the adjacent conversation and try again.'
                )}
              </p>
            ) : null}
          </section>
        </SecuritySurface>
      ) : null}

      {!switching && (!persistent || saved) ? (
        <WatchEditor key={saved ? 'saved' : 'temporary'} model={model} saved={saved} />
      ) : null}
    </div>
  )
}
