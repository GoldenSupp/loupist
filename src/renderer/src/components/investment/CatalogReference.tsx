import { useRef, useState } from 'react'
import { Check, MessageSquareQuote } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { CatalogAsset } from '../../../../shared/asset-catalog'
import { useAppStore } from '@/store'
import { appendQuoteToChatDraft } from '../native-chat/drafts/native-chat-selection-quote-draft'
import { workspaceChatTargetFor } from '../native-chat/selection-quotes/native-chat-workspace-selection'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import type { InvestmentModel } from './investment-context'
import { resolveWatchDisplay } from './watch-display'
import { ChatDraft, SessionChoices } from './SessionChoices'

export type Choice = { candidate: CatalogAsset; stale?: boolean; token?: string }

function loadAssetCatalog() {
  return import('../../../../shared/asset-catalog')
}

export async function searchLocalWatchCatalog(query: string): Promise<Choice[]> {
  const catalog = await loadAssetCatalog()
  return catalog.searchAssetCatalog(query, 12).map((candidate) => ({ candidate }))
}

export function buildCatalogQuoteText(
  candidate: CatalogAsset,
  locale: string,
  primaryLabel?: string
): string {
  const display = resolveWatchDisplay({ name: '', market: '', currency: '', candidate }, locale)
  const title = primaryLabel || display.primaryName
  const meta = [display.ticker, display.exchange, candidate.securityType]
    .filter(Boolean)
    .join(' · ')
  return [title, meta, candidate.figi].filter(Boolean).join('\n')
}

export function WatchCitationPopover({
  model,
  keepFocus,
  quoteText,
  disabled
}: {
  model: InvestmentModel
  keepFocus?: boolean
  quoteText: string
  disabled?: boolean
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<string | null>(null)
  const [appended, setAppended] = useState(false)
  const session = model.sessions.find((item) => item.id === target)
  const label = t('investment.citeInChat', 'Cite in chat')

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          setTarget(null)
          setAppended(false)
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted-inset"
              disabled={disabled}
              aria-label={label}
            >
              <MessageSquareQuote />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent align="end" tone="panel" className="w-80">
        <div className="space-y-3 p-3 text-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <span className="font-medium text-foreground">{label}</span>
            {appended ? (
              <span className="inline-flex items-center gap-1 text-status-success">
                <Check className="size-3" />
                {t('investment.watchAppendedShort', 'Added to draft')}
              </span>
            ) : null}
          </div>
          {!session ? (
            <SessionChoices
              sessions={model.sessions}
              choose={(id) => {
                setTarget(id)
                setAppended(false)
              }}
              cancel={() => setOpen(false)}
            />
          ) : (
            <div className="space-y-2">
              <p className="truncate text-muted-foreground">{session.label}</p>
              {keepFocus ? (
                <VisibleChatDraft
                  key={JSON.stringify([session.id, quoteText])}
                  model={model}
                  sessionId={session.id}
                  text={quoteText}
                  onAppended={() => setAppended(true)}
                />
              ) : (
                <ChatDraft
                  key={JSON.stringify([session.id, quoteText])}
                  model={model}
                  session={session}
                  text={quoteText}
                />
              )}
              <Button size="toolbar" variant="ghost" onClick={() => setTarget(null)}>
                {t('investment.changeSession', 'Change chat')}
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function VisibleChatDraft({
  model,
  sessionId,
  text,
  onAppended
}: {
  model: InvestmentModel
  sessionId: string
  text: string
  onAppended?: () => void
}) {
  const t = useTranslate()
  const [preview, setPreview] = useState(true)
  const [result, setResult] = useState<'failed' | 'appended' | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function close() {
    setPreview(false)
    trigger.current?.focus()
  }
  function append() {
    const chat =
      model.canUseSession(sessionId) &&
      workspaceChatTargetFor(useAppStore.getState(), model.scope.workspace, {
        kind: 'structured-session',
        sessionId
      })
    if (!chat) {
      setResult('failed')
      return
    }
    // Activating the adjacent chat would revoke this editor's grant and discard its draft.
    appendQuoteToChatDraft(chat.scopeKey, text)
    setResult('appended')
    onAppended?.()
    close()
  }
  return (
    <div
      className="space-y-2"
      onKeyDown={(event) => {
        if (preview && event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          close()
        }
      }}
    >
      {!preview ? (
        <Button
          ref={trigger}
          size="toolbar"
          variant="outline"
          aria-expanded={preview}
          onClick={() => {
            setResult(null)
            setPreview(true)
          }}
        >
          {t('investment.showRequest', 'Preview chat draft')}
        </Button>
      ) : null}
      {result === 'appended' && (
        <p role="status" className="text-status-success">
          {t('investment.watchAppended', 'Added to the chat draft without sending.')}
        </p>
      )}
      {preview && (
        <>
          <p className="text-xs text-muted-foreground">
            {t('investment.unsent', 'Adds to the existing draft without sending')}
          </p>
          <p className="whitespace-pre-wrap rounded-md bg-muted p-2.5 text-xs text-foreground">
            {text}
          </p>
          {result === 'failed' && (
            <p role="alert" className="text-destructive">
              {t(
                'investment.appendFailed',
                'The destination could not be verified. Check the conversation and try again.'
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="default" onClick={append}>
              {t('investment.append', 'Append to chat draft')}
            </Button>
            <Button size="sm" variant="ghost" onClick={close}>
              {t('investment.cancel', 'Cancel')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
