import { addQuoteToWorkspaceChat } from '../native-chat/selection-quotes/native-chat-workspace-selection'
import { useRef, useState, useLayoutEffect } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import { viewLabels } from './investment-labels'
import type { Citation, Session } from './investment-state'

export function SessionChoices({
  sessions,
  choose,
  cancel
}: {
  sessions: Session[]
  choose: (id: string) => void
  cancel: () => void
}) {
  const t = useTranslate()
  const picker = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    picker.current?.querySelector('button')?.focus()
  }, [])
  return (
    <section
      ref={picker}
      className="grid min-w-0 gap-2 rounded-lg border p-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          cancel()
        }
      }}
    >
      <h3 className="font-medium">
        {t('investment.session', 'Choose a conversation in this workspace')}
      </h3>
      {!sessions.length && (
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.noSessions',
            'Open a chat in this workspace from the tab bar, then return here.'
          )}
        </p>
      )}
      {sessions.map((item) => (
        <Button
          key={item.id}
          size="sm"
          variant="ghost-inset"
          className="min-w-0 justify-start"
          onClick={() => choose(item.id)}
        >
          <span className="truncate">{item.label}</span>
        </Button>
      ))}
      <Button size="toolbar" variant="ghost" className="justify-self-start" onClick={cancel}>
        {t('investment.close', 'Close')}
      </Button>
    </section>
  )
}

export function CitationText({ citation }: { citation: Citation }) {
  return (
    <blockquote className="border-l-2 pl-3">
      <p className="whitespace-pre-wrap">{citation.excerpt}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {[citation.source, citation.object, citation.revision, citation.location].join(' · ')}
      </p>
    </blockquote>
  )
}

export function ChatDraft({
  model,
  session,
  text
}: {
  model: InvestmentModel
  session: Session
  text: string
}) {
  const t = useTranslate()
  const [preview, setPreview] = useState(false)
  const [failed, setFailed] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  function close() {
    setPreview(false)
    trigger.current?.focus()
  }
  function append() {
    if (
      !model.canUseSession(session.id) ||
      !addQuoteToWorkspaceChat(
        model.scope.workspace,
        { kind: 'structured-session', sessionId: session.id },
        text
      )
    ) {
      setFailed(true)
      return
    }
    setPreview(false)
  }
  return (
    <div
      className="space-y-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && preview) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <Button
        ref={trigger}
        size="toolbar"
        variant="outline"
        aria-expanded={preview}
        onClick={() => {
          setPreview(!preview)
          setFailed(false)
        }}
      >
        {t('investment.showRequest', 'Preview chat draft')}
      </Button>
      {preview && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {session.label} · {t('investment.unsent', 'Adds to the existing draft without sending')}
          </p>
          <p className="whitespace-pre-wrap rounded-md bg-muted p-3">{text}</p>
          {failed && (
            <p role="alert" className="text-destructive">
              {t(
                'investment.appendFailed',
                'The destination could not be verified. Check the conversation and try again.'
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={append}>
              {t('investment.append', 'Append to chat draft')}
            </Button>
            <Button size="sm" variant="ghost" onClick={close}>
              {t('investment.cancel', 'Cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function Cite({ model, citation }: { model: InvestmentModel; citation: Citation }) {
  const t = useTranslate()
  const [captured, setCaptured] = useState<Citation | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const session = model.sessions.find((item) => item.id === target)
  const close = () => {
    setCaptured(null)
    setTarget(null)
    trigger.current?.focus()
  }
  return (
    <div
      className="space-y-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && captured) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <Button
        ref={trigger}
        size="toolbar"
        variant="outline"
        aria-expanded={!!captured}
        onClick={() => (captured ? close() : setCaptured(citation))}
      >
        {t('investment.cite', 'Cite this revision')}
      </Button>
      {captured && (
        <>
          <CitationText citation={captured} />
          {!session ? (
            <SessionChoices sessions={model.sessions} choose={setTarget} cancel={close} />
          ) : (
            <div className="space-y-2">
              <p>{session.label}</p>
              <Button
                size="toolbar"
                variant="outline"
                onClick={() => {
                  if (!model.canUseSession(session.id)) {
                    return
                  }
                  model.actions.cite(session.id, { citation: captured })
                  model.actions.begin(session.id)
                  model.open('setup', viewLabels(t).setup)
                }}
              >
                {t('investment.toDesign', 'Add to design draft')}
              </Button>
              <ChatDraft
                model={model}
                session={session}
                text={`${[
                  captured.source,
                  captured.object,
                  captured.revision,
                  captured.location
                ].join(' · ')}\n${captured.excerpt}`}
              />
              <Button size="toolbar" variant="ghost" onClick={close}>
                {t('investment.close', 'Close')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
