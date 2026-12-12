import { useLayoutEffect, useRef, useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import {
  useInvestment,
  useInvestmentContext,
  type Context,
  type InvestmentModel
} from './investment-context'
import {
  knowledgeViews,
  viewEntity,
  workspaceKey,
  type InvestmentView,
  type Citation,
  type KnowledgeView
} from './investment-state'
import { viewLabels } from './investment-labels'
import { PortfolioReadout } from './PortfolioReadout'
import { SavedPortfolio } from './SavedPortfolio'
import { PaperPortfolio, type PaperPane } from './PaperPortfolio'
import type { PortfolioInput } from './portfolio-input'
import { InvestmentSetup } from './InvestmentSetup'
import { PrivateKnowledgeSetup } from './PrivateKnowledgeSetup'
import { WorldEditor } from './world-editor/WorldEditor'
import { PublishedGraph } from './knowledge-graph/PublishedGraph'
import { Watchlist } from './Watchlist'
import { ChatDraft, Cite, CitationText, SessionChoices } from './SessionChoices'

const views: InvestmentView[] = ['setup', 'watch', 'portfolio', ...knowledgeViews]

export default function InvestmentPane({
  workspaceId,
  entityId,
  isFocused,
  paneTabId,
  paper,
  portfolio
}: {
  paneTabId?: string
  paper?: PaperPane
  workspaceId: string
  entityId: string
  isFocused: boolean
  portfolio?: PortfolioInput | null
}) {
  const t = useTranslate()
  const scope = useInvestmentContext()
  const view = scope && views.find((item) => viewEntity(scope, item) === entityId)
  if (!scope || scope.workspace !== workspaceId || !view) {
    return (
      <p className="p-5 text-sm text-muted-foreground">
        {t('investment.unavailable', 'This view is unavailable in the current workspace.')}
      </p>
    )
  }
  return (
    <Surface
      key={workspaceKey(scope)}
      scope={scope}
      view={view}
      isFocused={isFocused}
      paneTabId={isFocused ? paneTabId : undefined}
      paper={paper}
      portfolio={portfolio}
    />
  )
}

function Surface({
  scope,
  view,
  isFocused,
  paneTabId,
  paper,
  portfolio
}: {
  paneTabId?: string
  paper?: PaperPane
  scope: Context
  view: InvestmentView
  isFocused: boolean
  portfolio?: PortfolioInput | null
}) {
  const t = useTranslate()
  const model = useInvestment(scope)
  const section = useRef<HTMLElement>(null)
  const wasReviewing = useRef(false)
  const { workspace, actions, current } = model
  const title =
    view === 'custom' && current?.custom.enabled && current.customName
      ? current.customName
      : viewLabels(t)[view]
  const workspaceName = scope.workspaceName === scope.title ? null : scope.workspaceName
  const pin = workspace.pinned
  const stage =
    view === 'setup' && workspace.editing
      ? workspace.drafts.get(workspace.selected)?.review
        ? 'review'
        : 'editing'
      : 'read'
  useLayoutEffect(() => {
    const node = section.current
    const reviewing = stage === 'review'
    const reviewChanged = stage !== 'read' && reviewing !== wasReviewing.current
    wasReviewing.current = reviewing
    if (!isFocused || !node || (!reviewChanged && node.contains(document.activeElement))) {
      return
    }
    const target =
      reviewing || reviewChanged ? node.querySelector<HTMLElement>('[data-review-focus]') : null
    if (target) {
      target.focus()
    } else {
      node.focus({ preventScroll: true })
    }
  }, [isFocused, stage])
  return (
    <section
      tabIndex={-1}
      aria-label={title}
      ref={section}
      className="@container scrollbar-sleek min-h-0 flex-1 overflow-y-auto bg-background text-sm text-foreground outline-none"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 wrap-anywhere @md:p-8">
        <header className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {[scope.hostName, scope.title, workspaceName].filter(Boolean).join(' · ')}
          </p>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-xs text-muted-foreground">
            {t(
              'investment.viewStorage',
              'Private view settings persist in this profile. Direct designs and temporary watchlists stay in this window until reload.'
            )}
          </p>
        </header>
        {pin && !pin.grantId && isFocused && (
          <aside className="space-y-2 rounded-lg border p-3">
            <CitationText citation={pin.citation} />
            <Button
              variant="ghost"
              size="toolbar"
              onClick={() => actions.update({ pinned: undefined })}
            >
              <PinOff />
              {t('investment.unpin', 'Unpin revision')}
            </Button>
            <Cite model={model} citation={pin.citation} />
          </aside>
        )}
        {view === 'setup' ? (
          <InvestmentSetup model={model}>
            {paper && scope.host === 'local' && (
              <PrivateKnowledgeSetup model={model} pane={paper} />
            )}
          </InvestmentSetup>
        ) : view === 'watch' ? (
          <Watchlist model={model} />
        ) : view === 'portfolio' ? (
          <Portfolio model={model} input={portfolio} paper={paper} />
        ) : (
          <Knowledge view={view} model={model} paneTabId={paneTabId} />
        )}
      </div>
    </section>
  )
}

function Portfolio({
  model,
  input,
  paper
}: {
  model: InvestmentModel
  input?: PortfolioInput | null
  paper?: PaperPane
}) {
  const t = useTranslate()
  const [route, setRoute] = useState<'record' | 'connect' | 'paper' | 'saved' | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const session = model.sessions.find((item) => item.id === target)
  const statement = model.workspace.statements.get(session?.id ?? '') ?? ''
  const trigger = useRef<HTMLButtonElement>(null)
  function cancel() {
    setRoute(null)
    setTarget(null)
    trigger.current?.focus()
  }
  return (
    <section
      className="min-w-0 space-y-4"
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          event.nativeEvent.keyCode !== 229 &&
          !event.repeat &&
          route &&
          route !== 'paper'
        ) {
          event.stopPropagation()
          event.preventDefault()
          cancel()
        }
      }}
    >
      {route === 'saved' ? (
        paper && !input && model.scope.host === 'local' ? (
          <SavedPortfolio model={model} pane={paper} cancel={cancel} />
        ) : (
          <Button variant="ghost" size="sm" onClick={cancel}>
            {t('investment.close', 'Close')}
          </Button>
        )
      ) : (
        route !== 'paper' && <PortfolioReadout input={input} model={model} target={target} />
      )}
      <div className="flex flex-wrap gap-2">
        {!input && paper && model.scope.host === 'local' && !route && (
          <Button type="button" size="sm" ref={trigger} onClick={() => setRoute('saved')}>
            {t('investment.savedOpen', 'Open saved holdings')}
          </Button>
        )}
        {route !== 'saved' && !input && paper && model.scope.host === 'local' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            ref={route === 'paper' ? trigger : undefined}
            aria-pressed={route === 'paper'}
            onClick={() => {
              if (route !== 'paper') {
                setTarget(null)
                setRoute('paper')
              }
            }}
          >
            {t('investment.localPaper', 'Enter a paper holding')}
          </Button>
        )}
        {route !== 'saved' &&
          route !== 'paper' &&
          (['record', 'connect'] as const).map((key) => (
            <Button
              key={key}
              size="sm"
              variant="outline"
              ref={key === route ? trigger : undefined}
              aria-pressed={key === route}
              onClick={() => {
                setRoute(key)
                setTarget(null)
              }}
            >
              {key === 'record'
                ? t('investment.record', 'Describe holdings in chat')
                : t('investment.connect', 'Ask about connecting')}
            </Button>
          ))}
      </div>
      {route === 'paper' && (!paper || input) && (
        <Button variant="ghost" size="sm" onClick={cancel}>
          {t('investment.close', 'Close')}
        </Button>
      )}
      {route === 'paper' && paper && !input && (
        <PaperPortfolio pane={paper} model={model} cancel={cancel} />
      )}
      {route && route !== 'paper' && route !== 'saved' && !session && (
        <SessionChoices sessions={model.sessions} choose={setTarget} cancel={cancel} />
      )}
      {route && route !== 'paper' && route !== 'saved' && session && (
        <>
          <p className="text-xs text-muted-foreground">{session.label}</p>
          {route === 'record' && (
            <label className="grid gap-2">
              {t(
                'investment.statement',
                'Describe the asset, quantity, unit and date. Distinguish current holdings, a change or a hypothetical example.'
              )}
              <Textarea
                value={statement}
                onChange={(event) => model.actions.statement(session.id, event.target.value)}
              />
            </label>
          )}
          {(route === 'connect' || statement.trim()) && (
            <ChatDraft
              model={model}
              session={session}
              text={
                route === 'record'
                  ? [
                      t(
                        'investment.recordPrompt',
                        'Summarize my statement for review. Separate current holdings, changes and assumptions. Leave unknowns blank. Do not save, trade or connect to any account.'
                      ),
                      statement
                    ].join('\n\n')
                  : t(
                      'investment.connectPrompt',
                      'Help me plan a read-only portfolio connection. Explain the required fields and permissions without requesting secrets, connecting or placing orders.'
                    )
              }
            />
          )}
          <Button variant="ghost" size="toolbar" onClick={() => setTarget(null)}>
            {t('investment.changeSession', 'Change conversation')}
          </Button>
        </>
      )}
    </section>
  )
}

function Knowledge({
  model,
  view,
  paneTabId
}: {
  model: InvestmentModel
  view: KnowledgeView
  paneTabId?: string
}) {
  const t = useTranslate()
  const { current, history, actions } = model
  const labels = viewLabels(t)
  const field = current?.[view]
  const citation: Citation = {
    sourceId: model.scope.owner,
    objectId: view,
    source: model.scope.title,
    object: view === 'custom' ? current?.customName || labels.custom : labels[view],
    revision: `v${history.length}`,
    location: t('investment.criteria', 'View definition'),
    excerpt: field?.text ?? ''
  }
  return (
    <section className="space-y-4">
      <h2 className="font-medium">
        {t('investment.criteria', 'View definition')} ·{' '}
        {t('investment.version', 'v{{number}}', {
          number: field?.text ? history.length : model.registered?.revision || history.length
        })}
      </h2>
      {field?.enabled ? (
        <>
          <p className="whitespace-pre-wrap">
            {field.text || t('investment.noCriteria', 'No definition yet.')}
          </p>
          {field.text && (
            <div className="space-y-2">
              <Button
                variant="ghost"
                size="toolbar"
                onClick={() => actions.update({ pinned: { citation } })}
              >
                <Pin />
                {t('investment.pin', 'Pin revision')}
              </Button>
              <Cite model={model} citation={citation} />
            </div>
          )}
          {view === 'custom' && (
            <p className="text-settings-detail text-muted-foreground">
              {t(
                'investment.knowledgeUnavailable',
                'Source records and search are unavailable. Edit the definition in Investment setup.'
              )}
            </p>
          )}
        </>
      ) : view === 'custom' ? (
        <p>
          {t(
            'investment.viewDisabled',
            'This view is off. You can re-enable it in Investment setup.'
          )}
        </p>
      ) : null}
      {view !== 'custom' && field?.enabled && model.scope.host === 'local' && (
        <WorldEditor key={view} view={view} model={model} paneTabId={paneTabId} />
      )}
      {view !== 'custom' && (
        <PublishedGraph
          key={JSON.stringify([view, paneTabId, history.length])}
          model={model}
          view={view}
          paneTabId={paneTabId}
        />
      )}
      <Button variant="outline" size="sm" onClick={() => model.open('setup', labels.setup)}>
        {labels.setup}
      </Button>
    </section>
  )
}
