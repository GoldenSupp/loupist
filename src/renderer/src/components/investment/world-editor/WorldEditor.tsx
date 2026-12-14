import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { WorldEdit, WorldRevision } from '../../../../../shared/world-editor'
import { Button } from '../../ui/button'
import { Processor } from '../world-processor/Processor'
import { DraftReview } from '../world-processor/DraftReview'
import { useSuggestion } from '../world-processor/proposal'
import type { InvestmentModel } from '../investment-context'
import { graphRoute } from '../knowledge-graph/graph-session'
import { newDraft } from './Fact'
import { History, Revision } from './History'
import { useEditorLabels } from './labels'
import { confirmed, reviewedEdit, startEditor, useDraftBuffer, type EditorSession } from './session'

type Props = { model: InvestmentModel; paneTabId?: string; view?: 'world' | 'lens' }
type Stage = 'closed' | 'opening' | 'history' | 'detail' | 'edit' | 'review' | 'remove'
type Notice = 'revoked' | 'unavailable' | 'uncertain' | 'declined' | 'rejected'

export function WorldEditor({ model, paneTabId, view = 'world' }: Props) {
  const labels = useEditorLabels(view === 'lens')
  const [candidate] = useState(() => new AbortController())
  const choices = useAppStore(
    useShallow(() =>
      model.sessions.filter(
        ({ id }) => paneTabId && graphRoute(model, paneTabId, view, id, candidate.signal)
      )
    )
  )
  const active = useRef<EditorSession | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const root = useRef<HTMLElement>(null)
  const [session, setSession] = useState<EditorSession | null>(null)
  const suggestion = useSuggestion(session)
  const [stage, setStage] = useState<Stage>('closed')
  const [rows, setRows] = useState<WorldRevision[]>([])
  const [selected, setSelected] = useState<WorldRevision>()
  const [visible, setVisible] = useState(!document.hidden)
  const [listening, setListening] = useState(false)
  const lastPane = useRef(paneTabId)
  const [include, setInclude] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [receipt, setReceipt] = useState<WorldEdit>()
  const [busy, setBusy] = useState(false)
  const key = JSON.stringify(session?.target)
  const { work, setBuffer, clear } = useDraftBuffer(key)
  const draft = work?.draft
  const retry = busy ? undefined : work?.retry
  const chat = choices.find((item) => item.id === session?.target.sessionId)
  const live =
    session &&
    chat &&
    paneTabId &&
    visible &&
    graphRoute(model, paneTabId, view, chat.id, session.signal)
  const matches = !!live && JSON.stringify(live.target) === key
  const ready = !!window.api?.worldEditor && listening
  const expireSession = useEffectEvent(close)
  useLayoutEffect(() => {
    if (paneTabId) {
      lastPane.current = paneTabId
    }
  }, [paneTabId])
  useLayoutEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    const stop = window.api?.onWorldEditorInvalidated?.((id) => {
      if (id !== lastPane.current) {
        return
      }
      clear()
      expireSession('revoked', !!active.current)
    })
    setListening(!!stop)
    return () => {
      stop?.()
      document.removeEventListener('visibilitychange', update)
    }
  }, [clear])

  useLayoutEffect(
    () => () => {
      active.current?.close()
      active.current = null
    },
    []
  )
  useLayoutEffect(() => {
    if (session && !matches) {
      expireSession(undefined, false)
    }
  }, [matches, session])
  useLayoutEffect(() => {
    const node = root.current
    if (!node || stage === 'closed' || !paneTabId) {
      return
    }
    if (document.activeElement !== document.body && !node.contains(document.activeElement)) {
      return
    }
    const target =
      stage === 'edit'
        ? node.querySelector('input')
        : node.querySelector<HTMLElement>('[data-stage]')
    target?.focus()
  }, [stage, paneTabId])

  function go(next: Stage) {
    setInclude(false)
    setNotice(undefined)
    setReceipt(undefined)
    setStage(next)
  }
  function close(reason?: Notice, restore = true) {
    active.current?.close()
    active.current = null
    suggestion.set(undefined)
    setSession(null)
    setSelected(undefined)
    setRows([])
    setBusy(false)
    go('closed')
    setNotice(reason)
    if (
      restore &&
      (document.activeElement === document.body || root.current?.contains(document.activeElement))
    ) {
      trigger.current?.focus()
    }
  }
  async function open(id: string, button: HTMLButtonElement) {
    if (!paneTabId || active.current) {
      return
    }
    trigger.current = button
    const expire = (revoked: boolean) => {
      if (revoked) {
        clear()
      }
      close(revoked ? 'revoked' : undefined, false)
    }
    const next = startEditor(model, paneTabId, id, expire, view)
    if (!next) {
      setNotice('unavailable')
      return
    }
    active.current = next
    setSession(next)
    go('opening')
    const result = await next.request()
    if (active.current !== next || next.signal.aborted) {
      return
    }
    if (!result?.ok) {
      close('unavailable')
      return
    }
    setRows(result.revisions)
    go('history')
  }
  function begin(row?: WorldRevision) {
    setBuffer({ draft: newDraft(view === 'lens', row) })
    go('edit')
  }
  function back() {
    if (busy) {
      return
    }
    if (stage === 'review') {
      go(retry?.op === 'save' ? 'history' : 'edit')
    } else if (stage === 'remove') {
      go('detail')
    } else if (stage === 'detail' || stage === 'edit') {
      suggestion.reject()
      go('history')
    } else {
      close()
    }
  }
  async function commit() {
    if (!session || active.current !== session || busy || !matches) {
      return
    }
    const edit =
      stage === 'review'
        ? suggestion.attach(reviewedEdit(work, include))
        : stage === 'remove' && selected
          ? reviewedEdit(work, false, selected)
          : undefined
    if (!edit) {
      return
    }
    setBusy(true)
    setNotice(undefined)
    setBuffer({ draft, retry: edit })
    const result = await session.request(edit)
    if (active.current !== session || session.signal.aborted) {
      return
    }
    setBusy(false)
    if (!result || (!result.ok && result.reason === 'unavailable')) {
      close('uncertain')
      return
    }
    if (!result.ok) {
      setBuffer({ draft })
      if (edit.op === 'save' && edit.proposalId && !suggestion.value) {
        go('history')
      }
      setNotice(result.reason === 'cancelled' ? 'declined' : 'rejected')
      return
    }
    const row = confirmed(edit, result)
    if (!row) {
      close('uncertain')
      return
    }
    suggestion.set(undefined)
    setRows(result.revisions)
    setSelected(row)
    setBuffer(undefined)
    go('detail')
    setReceipt(edit)
  }

  if (!paneTabId || !visible) {
    return null
  }
  const previous = draft?.previousRevisionId
  const heading = {
    opening: labels.pending,
    history: labels.history,
    review: labels.review,
    remove: labels.remove,
    edit: previous ? labels.correction : labels.new,
    detail: labels.revision,
    closed: ''
  }[stage]
  return (
    <section
      ref={root}
      className="min-w-0 space-y-3 border-t pt-3 wrap-anywhere"
      onKeyDown={(event) => {
        if (
          stage !== 'closed' &&
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !isImeOwnedKeyboardEvent(event)
        ) {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) {
            back()
          }
        }
      }}
    >
      <h3 className="text-xs font-medium text-foreground">{labels.title}</h3>
      {!ready ? (
        <p role="status" className="text-xs text-muted-foreground">
          {labels.unavailable}
        </p>
      ) : (
        <>
          {choices.length === 0 ? (
            <p className="text-xs text-muted-foreground">{labels.intro}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {choices.map(({ id, label }) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant="outline"
                className="h-auto min-h-8 max-w-full text-left whitespace-normal"
                aria-expanded={session?.target.sessionId === id}
                aria-disabled={!!session}
                onClick={(event) => void open(id, event.currentTarget)}
              >
                {labels.open} · {label}
              </Button>
            ))}
          </div>
          {session && chat && matches && (
            <div className="min-w-0 space-y-3 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4
                  tabIndex={-1}
                  data-stage=""
                  className="font-medium focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {heading}
                </h4>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => close()}
                >
                  {labels.close}
                </Button>
              </div>
              <p className="text-settings-detail text-muted-foreground">
                {labels[model.scope.kind]} · {model.scope.title} · {chat.label}
              </p>
              {stage === 'history' && view === 'world' && <Processor session={session} />}
              {stage === 'history' && (
                <History
                  labels={labels}
                  rows={rows}
                  retry={retry}
                  draft={!!draft}
                  discard={() => setBuffer(undefined)}
                  revise={() => {
                    setBuffer({ draft })
                    go('edit')
                  }}
                  resume={() => go(retry?.op === 'save' ? 'review' : 'edit')}
                  begin={() => begin()}
                  inspect={(row) => {
                    setSelected(row)
                    go('detail')
                  }}
                />
              )}
              {selected && (stage === 'detail' || stage === 'remove') && (
                <Revision
                  labels={labels}
                  selected={selected}
                  receipt={receipt}
                  removing={stage === 'remove'}
                  draft={!!draft}
                  correct={() => begin(selected)}
                  remove={() => go('remove')}
                  back={back}
                />
              )}
              {draft && (stage === 'edit' || stage === 'review') && (
                <DraftReview
                  session={session}
                  world={view === 'world'}
                  editing={stage === 'edit'}
                  suggestion={suggestion}
                  previous={previous}
                  fact={draft.fact}
                  rows={rows}
                  labels={labels}
                  retry={retry}
                  include={include}
                  setInclude={setInclude}
                  busy={busy}
                  change={(fact) => setBuffer({ draft: { ...draft, fact } })}
                  review={() => go('review')}
                  cancel={back}
                />
              )}
              {(stage === 'review' || stage === 'remove') && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="h-auto min-h-8 max-w-full text-left whitespace-normal"
                      disabled={busy || (retry?.op === 'save' && retry.available !== include)}
                      onClick={() => void commit()}
                    >
                      {retry?.op === 'save' ||
                      (retry?.op === 'remove' && retry.revisionId === selected?.revisionId)
                        ? labels.retry
                        : stage === 'remove'
                          ? labels.remove
                          : include
                            ? labels.saveInclude
                            : labels.save}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={back}>
                      {stage === 'remove' || retry?.op === 'save' ? labels.cancel : labels.edit}
                    </Button>
                  </div>
                  {busy && <p role="status">{labels.pendingWrite}</p>}
                </>
              )}
            </div>
          )}
          {notice && (
            <p role="alert" className="text-settings-detail text-destructive">
              {labels[notice]}
            </p>
          )}
        </>
      )}
    </section>
  )
}
