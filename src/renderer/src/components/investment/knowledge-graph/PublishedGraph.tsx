import { useLayoutEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import type { DesktopGraph } from '../../../../../shared/knowledge-graph'
import type { GraphView } from './input'
import { KnowledgeGraph } from './KnowledgeGraph'
import { graphRoute, readPublishedGraph, type GraphState } from './graph-session'

export function PublishedGraph({
  model,
  view,
  paneTabId
}: {
  model: InvestmentModel
  view: GraphView
  paneTabId?: string
}) {
  const t = useTranslate()
  const field = model.current?.[view]
  const api = window.api?.knowledgeGraph
  if (!field) {
    return (
      <p>{t('investment.graph.configure', 'Configure this view in Investment setup first.')}</p>
    )
  }
  if (!field.enabled) {
    return (
      <p>
        {t(
          'investment.viewDisabled',
          'This view is off. You can re-enable it in Investment setup.'
        )}
      </p>
    )
  }
  if (!api || model.scope.host !== 'local' || !paneTabId) {
    return (
      <p className="text-xs text-muted-foreground">
        {t(
          'investment.graph.local',
          'Open in a local workspace pane to browse stored graph records.'
        )}
      </p>
    )
  }
  return <Reader model={model} view={view} paneTabId={paneTabId} api={api} />
}

function Reader({
  model,
  view,
  paneTabId,
  api
}: {
  model: InvestmentModel
  view: GraphView
  paneTabId: string
  api: DesktopGraph
}) {
  const t = useTranslate()
  const [state, setState] = useState<GraphState | null>(null)
  const section = useRef<HTMLElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const restore = useRef(false)
  const [hidden, setHidden] = useState(() => document.hidden)
  const active = useRef<AbortController | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [candidate] = useState(() => new AbortController())
  const choices = useAppStore(
    useShallow(() =>
      hidden
        ? []
        : model.sessions.filter(({ id }) =>
            graphRoute(model, paneTabId, view, id, candidate.signal)
          )
    )
  )
  useLayoutEffect(() => {
    function visibility() {
      setHidden(document.hidden)
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      active.current?.abort()
      active.current = null
    }
  }, [])
  useLayoutEffect(() => {
    if (restore.current && state === 'unavailable' && !document.hidden) {
      status.current?.focus({ preventScroll: true })
    }
    restore.current = false
  }, [state])
  function close() {
    active.current?.abort()
    active.current = null
    setState(null)
    trigger.current?.focus()
  }
  function open(id: string, button: HTMLButtonElement) {
    active.current?.abort()
    const lifetime = new AbortController()
    active.current = lifetime
    trigger.current = button
    setState('pending')
    readPublishedGraph(api, model, paneTabId, view, id, lifetime, (result) => {
      if (active.current === lifetime) {
        restore.current =
          result === 'unavailable' && !!section.current?.contains(document.activeElement)
        setState(result)
      }
    })
  }
  const reading = state !== null && state !== 'unavailable'
  return (
    <section
      ref={section}
      className="min-w-0 space-y-2"
      onKeyDown={(event) => {
        if (
          reading &&
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !isImeOwnedKeyboardEvent(event)
        ) {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) {
            close()
          }
        }
      }}
    >
      {choices.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t(
            'investment.graph.beside',
            'Open a chat beside this pane to explore reviewed graph records.'
          )}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {choices.map(({ id, label }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant="outline"
            className="min-w-0 max-w-full"
            onClick={(event) => open(id, event.currentTarget)}
          >
            <span className="truncate">
              {t('investment.graph.open', 'Open graph')} · {label}
            </span>
          </Button>
        ))}
        {reading && (
          <Button type="button" size="sm" variant="ghost" onClick={close}>
            {t('investment.graph.close', 'Close graph')}
          </Button>
        )}
      </div>
      {typeof state === 'string' && (
        <p
          ref={status}
          tabIndex={-1}
          role="status"
          className="text-settings-detail text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {state === 'pending'
            ? t('investment.graph.pending', 'Checking the published revision…')
            : state === 'empty'
              ? t('investment.graph.noReviewed', 'No reviewed records are visible to this chat.')
              : t('investment.graph.denied', 'Graph unavailable for this chat.')}
        </p>
      )}
      {state && typeof state === 'object' && !state.signal.aborted && (
        <KnowledgeGraph input={state} scope={model.scope} view={view} enabled />
      )}
    </section>
  )
}
