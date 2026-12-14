import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { addQuoteToWorkspaceChat } from '../../native-chat/selection-quotes/native-chat-workspace-selection'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import { SessionChoices } from '../SessionChoices'

export function WorldAskAgentBox({
  model,
  draftText,
  onClose
}: {
  model: InvestmentModel
  draftText: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(() =>
    model.sessions.length === 1 ? model.sessions[0].id : null
  )
  const [draftAppended, setDraftAppended] = useState(false)
  const [draftFailed, setDraftFailed] = useState(false)

  const activeSession = model.sessions.find((session) => session.id === selectedSessionId)

  const appendDraft = () => {
    if (!activeSession) {
      return
    }
    const ok =
      model.canUseSession(activeSession.id) &&
      addQuoteToWorkspaceChat(
        model.scope.workspace,
        { kind: 'structured-session', sessionId: activeSession.id },
        draftText
      )
    if (!ok) {
      setDraftFailed(true)
      return
    }
    setDraftFailed(false)
    setDraftAppended(true)
  }

  return (
    <div
      data-world-ask-draft="true"
      className="space-y-2 rounded-md border border-border bg-background p-2.5"
    >
      {!activeSession ? (
        <SessionChoices
          sessions={model.sessions}
          choose={(id) => {
            setSelectedSessionId(id)
            setDraftFailed(false)
            setDraftAppended(false)
          }}
          cancel={onClose}
        />
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <span className="truncate font-medium text-foreground">{activeSession.label}</span>
            {model.sessions.length > 1 ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setSelectedSessionId(null)}
              >
                {t('investment.changeSession', 'Change chat')}
              </Button>
            ) : null}
          </div>
          <p className="text-2xs text-muted-foreground">
            {t('investment.unsent', 'Adds to the existing draft without sending')}
          </p>
          <pre className="scrollbar-sleek max-h-36 overflow-y-auto rounded-md bg-muted p-2 font-sans text-2xs whitespace-pre-wrap text-foreground">
            {draftText}
          </pre>
          {draftAppended ? (
            <p role="status" className="text-2xs text-status-success">
              {t('investment.watchAppended', 'Added to the chat draft without sending.')}
            </p>
          ) : null}
          {draftFailed ? (
            <p role="alert" className="text-2xs text-destructive">
              {t(
                'investment.appendFailed',
                'The destination could not be verified. Check the conversation and try again.'
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="xs" variant="default" onClick={appendDraft}>
              {t('investment.append', 'Append to chat draft')}
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={onClose}>
              {t('investment.cancel', 'Cancel')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
