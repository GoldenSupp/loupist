import { useEffect, useRef, useState } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { CatalogAsset } from '../../../../shared/asset-catalog'
import type { AssetSelection } from '../../../../shared/asset-selection'
import { useAppStore } from '@/store'
import { appendQuoteToChatDraft } from '../native-chat/drafts/native-chat-selection-quote-draft'
import { workspaceChatTargetFor } from '../native-chat/selection-quotes/native-chat-workspace-selection'
import type { WatchSession } from './watch-session'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import { ChatDraft, SessionChoices } from './SessionChoices'

export type Choice = { candidate: CatalogAsset; stale?: boolean; token?: string }

function loadAssetCatalog() {
  return import('../../../../shared/asset-catalog')
}

async function searchCatalog(query: string): Promise<Choice[]> {
  const catalog = await loadAssetCatalog()
  return catalog.searchAssetCatalog(query, 12).map((candidate) => ({ candidate }))
}

export function Candidates({
  session,
  query,
  choose,
  back,
  focusFirst
}: {
  query: string
  session?: WatchSession
  choose: (choice: Choice) => void
  back: () => void
  focusFirst?: (button: HTMLButtonElement | null) => void
}) {
  const t = useTranslate()
  const [results, setResults] = useState<Choice[] | null>()
  useEffect(() => {
    let active = true
    const search = session ? session.search(query) : searchCatalog(query)
    void search
      .catch(() => null)
      .then((items) => {
        if (active) {
          setResults(items)
        }
      })
    return () => {
      active = false
    }
  }, [session, query])
  return (
    <div className="min-w-0 space-y-1">
      <p role="status" className="text-xs text-muted-foreground">
        {results?.length ? (
          <span className="sr-only">
            {t('investment.candidateCount', 'Showing {{number}} local matches', {
              number: results.length
            })}
          </span>
        ) : results === null ? (
          t(
            'investment.catalogUnavailable',
            'Local catalog unavailable. You can still add your entry.'
          )
        ) : (
          results?.length === 0 &&
          t(
            'investment.catalogEmpty',
            'No local matches. Try another name or add your entry as written.'
          )
        )}
      </p>
      {!!results?.length && (
        <div className="scrollbar-sleek max-h-64 overflow-y-auto rounded-md border p-1">
          {results.map((choice, index) => (
            <Button
              key={choice.candidate.figi}
              ref={index === 0 ? focusFirst : undefined}
              variant="ghost-inset"
              size="menu"
              className="h-auto w-full justify-start text-left whitespace-normal"
              onClick={() => choose(choice)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  const next =
                    event.key === 'ArrowDown'
                      ? event.currentTarget.nextElementSibling
                      : event.currentTarget.previousElementSibling
                  if (next instanceof HTMLButtonElement) {
                    next.focus()
                  } else if (event.key === 'ArrowUp') {
                    back()
                  }
                }
              }}
            >
              <CandidateSummary candidate={choice.candidate} stale={choice.stale} />
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function referenceLines(t: Translate, candidate: CatalogAsset) {
  const {
    name,
    ticker,
    exchCode,
    marketSector,
    securityType,
    figi,
    compositeFIGI,
    shareClassFIGI
  } = candidate
  const market = exchCode
    ? t('investment.marketCode', 'OpenFIGI market code {{code}}', { code: exchCode })
    : t('investment.unknownMarket', 'Market unspecified')
  const level =
    figi === compositeFIGI
      ? t('investment.composite', 'Market composite')
      : figi === shareClassFIGI
        ? t('investment.shareClass', 'Share class')
        : null
  return [
    [ticker, name].filter(Boolean).join(' · '),
    [market, marketSector, securityType].filter(Boolean).join(' · '),
    [level, `FIGI ${figi}`].filter(Boolean).join(' · ')
  ]
}

export function CandidateSummary({
  candidate,
  stale
}: {
  candidate: CatalogAsset
  stale?: boolean
}) {
  const t = useTranslate()
  const [title, details, identifier] = referenceLines(t, candidate)
  return (
    <span className="grid min-w-0 gap-0.5 text-xs font-normal text-muted-foreground">
      <bdi className="text-sm font-medium text-foreground">{title}</bdi>
      <bdi>{details}</bdi>
      <bdi>{identifier}</bdi>
      {stale && <bdi>{t('investment.staleReference', 'Possibly outdated reference')}</bdi>}
    </span>
  )
}

export function CatalogReference({
  model,
  keepFocus,
  selection,
  reuse,
  candidate,
  stale
}: {
  model: InvestmentModel
  keepFocus?: boolean
  selection?: AssetSelection
  reuse?: (selection: AssetSelection) => void
  candidate: CatalogAsset
  stale?: boolean
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const session = model.sessions.find((item) => item.id === target)
  const source = t('investment.localCandidate', 'Local OpenFIGI candidate · {{date}}', {
    date: candidate.retrievedAt.slice(0, 10)
  })
  const text = [
    source,
    stale && t('investment.staleReference', 'Possibly outdated reference'),
    ...referenceLines(t, candidate)
  ]
    .filter(Boolean)
    .join('\n')
  function close() {
    setOpen(false)
    setTarget(null)
    trigger.current?.focus()
  }
  return (
    <div
      className="min-w-0 space-y-2 border-l-2 pl-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation()
          event.preventDefault()
          close()
        }
      }}
    >
      <p className="text-xs text-muted-foreground">{source}</p>
      <CandidateSummary candidate={candidate} stale={stale} />
      {selection &&
        selection.source === 'openfigi' &&
        selection.id === candidate.figi &&
        !selection.stale &&
        !stale && (
          <div>
            <Button
              variant="outline"
              size="toolbar"
              disabled={!reuse}
              onClick={() => reuse?.(selection)}
            >
              {t('investment.reuseReference', 'Use in new entry')}
            </Button>
          </div>
        )}
      <Button
        ref={trigger}
        variant="outline"
        size="toolbar"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {t('investment.referenceChat', 'Use reference in chat')}
      </Button>
      {open && !session && (
        <SessionChoices
          sessions={model.sessions}
          choose={(id) => {
            setTarget(id)
            trigger.current?.focus()
          }}
          cancel={close}
        />
      )}
      {open && session && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{session.label}</p>
          {keepFocus ? (
            <VisibleChatDraft
              key={JSON.stringify([session.id, text])}
              model={model}
              sessionId={session.id}
              text={text}
            />
          ) : (
            <ChatDraft
              key={JSON.stringify([session.id, text])}
              model={model}
              session={session}
              text={text}
            />
          )}
          <Button size="toolbar" variant="ghost" onClick={close}>
            {t('investment.close', 'Close')}
          </Button>
        </div>
      )}
    </div>
  )
}

function VisibleChatDraft({
  model,
  sessionId,
  text
}: {
  model: InvestmentModel
  sessionId: string
  text: string
}) {
  const t = useTranslate()
  const [preview, setPreview] = useState(false)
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
      <Button
        ref={trigger}
        size="toolbar"
        variant="outline"
        aria-expanded={preview}
        onClick={() => {
          setResult(null)
          setPreview(!preview)
        }}
      >
        {t('investment.showRequest', 'Preview chat draft')}
      </Button>
      {result === 'appended' && (
        <p role="status">
          {t('investment.watchAppended', 'Added to the chat draft without sending.')}
        </p>
      )}
      {preview && (
        <>
          <p className="text-xs text-muted-foreground">
            {t('investment.unsent', 'Adds to the existing draft without sending')}
          </p>
          <p className="whitespace-pre-wrap rounded-md bg-muted p-3">{text}</p>
          {result === 'failed' && (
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
        </>
      )}
    </div>
  )
}
