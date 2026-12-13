import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import type { InvestmentModel } from './investment-context'
import { SessionChoices } from './SessionChoices'
import { WatchEditor } from './WatchEditor'
import { connectWatch } from './watch-target'
import { openWatchSession, type WatchState } from './watch-session'

export function Watchlist({ model }: { model: InvestmentModel }) {
  const t = useTranslate()
  const [state, setState] = useState<WatchState | 'choose' | null>(null)
  const stop = useRef<(() => void) | undefined>(undefined)
  const trigger = useRef<HTMLButtonElement>(null)
  const api =
    model.scope.host === 'local' && Object.hasOwn(window.api ?? {}, 'assets')
      ? window.api.assets
      : undefined
  const workspace = model.scope.workspace
  const persistent = !!api && model.scope.kind === 'project'
  useLayoutEffect(() => {
    if (persistent && api) {
      return openWatchSession(
        api,
        { workspace },
        () => true,
        () => () => {},
        setState
      )
    }
    return undefined
  }, [api, persistent, workspace])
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
  return (
    <div className="space-y-4 wrap-anywhere">
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'investment.watchHelp',
          'Search OpenFIGI offline or add a name as written. The watchlist keeps duplicates and does not track holdings or prices.'
        )}
      </p>
      <SecuritySurface>
        <section className="min-w-0 space-y-2">
          <h2 className="font-medium">
            {saved
              ? t('investment.savedWatch', 'Saved on this device · {{name}}', {
                  name: persistent
                    ? model.scope.title
                    : (sessions.find((item) => item.id === saved.session.sessionId)?.label ?? '')
                })
              : persistent
                ? state === 'denied'
                  ? t(
                      'investment.unavailable',
                      'This view is unavailable in the current workspace.'
                    )
                  : t('investment.watchOpening', 'Opening saved list…')
                : t('investment.temporaryWatch', 'Temporary list · this window only')}
          </h2>
          {api && !persistent && (
            <>
              {!saved && (
                <p className="text-settings-detail text-muted-foreground">
                  {t(
                    'investment.savedHelp',
                    'To save or reopen a list, choose a local chat visible beside this panel. Temporary entries stay separate.'
                  )}
                </p>
              )}
              <Button
                ref={trigger}
                size="sm"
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
                    : t('investment.openSaved', 'Open saved list')}
              </Button>
              {state === 'choose' && (
                <SessionChoices
                  sessions={sessions}
                  choose={(id) => {
                    trigger.current?.focus()
                    stop.current?.()
                    stop.current = connectWatch(model, api, id, setState)
                  }}
                  cancel={close}
                />
              )}
              {state === 'opening' && (
                <p role="status">{t('investment.watchOpening', 'Opening saved list…')}</p>
              )}
              {state === 'denied' && (
                <p role="alert">
                  {t(
                    'investment.watchDenied',
                    'Saved list unavailable or access ended. Check the visible chat and try again.'
                  )}
                </p>
              )}
            </>
          )}
        </section>
      </SecuritySurface>
      {!switching && (!persistent || saved) && (
        <WatchEditor key={saved ? 'saved' : 'temporary'} model={model} saved={saved} />
      )}
    </div>
  )
}
