import { addQuoteToWorkspaceChat } from '../native-chat/selection-quotes/native-chat-workspace-selection'
import { useRef, useState, useLayoutEffect } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import type { Session } from './investment-state'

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
