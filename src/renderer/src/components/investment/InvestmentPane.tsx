import { useLayoutEffect, useRef, useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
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
import type { PortfolioInput } from './portfolio-input'
import { InvestmentSetup } from './InvestmentSetup'
import { ChatDraft, Cite, CitationText, SessionChoices } from './SessionChoices'

const views: InvestmentView[] = ['setup', 'watch', 'portfolio', ...knowledgeViews]

export default function InvestmentPane({
  workspaceId,
  entityId,
  isFocused,
  portfolio
}: {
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
      portfolio={portfolio}
    />
  )
}

function Surface({
  scope,
  view,
  isFocused,
  portfolio
}: {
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
    view === 'custom' && current?.custom.enabled ? current.customName : viewLabels(t)[view]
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
            {[
              scope.hostName,
              scope.title,
              scope.workspaceName === scope.title ? null : scope.workspaceName
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-xs text-muted-foreground">
            {t(
              'investment.windowOnly',
              'Investment changes stay in this window until reload. Chat drafts follow your chat settings.'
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
          <InvestmentSetup model={model} />
        ) : view === 'watch' ? (
          <Watch model={model} />
        ) : view === 'portfolio' ? (
          <Portfolio model={model} input={portfolio} />
        ) : (
          <Knowledge view={view} model={model} />
        )}
      </div>
    </section>
  )
}

function Watch({ model }: { model: InvestmentModel }) {
  const t = useTranslate()
  const {
    assets,
    actions,
    workspace: { asset }
  } = model
  const fields = {
    name: t('investment.asset', 'Asset or symbol'),
    market: t('investment.market', 'Listing market'),
    currency: t('investment.currency', 'Currency')
  }
  return (
    <div className="space-y-4">
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'investment.watchHelp',
          'Add names as written. Listings are kept separate. Quotes and market data are unavailable.'
        )}
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          actions.addAsset()
        }}
      >
        {(['name', 'market', 'currency'] as const).map((field) => (
          <label key={field} className="grid min-w-24 flex-1 gap-1 text-xs">
            {fields[field]}
            <Input
              required={field === 'name'}
              value={asset[field]}
              onChange={(event) =>
                actions.update({ asset: { ...asset, [field]: event.target.value } })
              }
            />
          </label>
        ))}
        <Button disabled={!asset.name.trim()} size="sm" type="submit">
          {t('investment.add', 'Add')}
        </Button>
      </form>
      {!assets.length && <p>{t('investment.emptyWatch', 'No assets on this list.')}</p>}
      <ul className="divide-y">
        {assets.map(({ id, asset: item }) => (
          <li key={id} className="flex items-center justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="font-medium">{item.name}</p>
              <p className="text-xs text-muted-foreground">
                {[
                  item.market || t('investment.unknownMarket', 'Market unspecified'),
                  item.currency || t('investment.unknownCurrency', 'Currency unspecified')
                ].join(' · ')}
              </p>
            </div>
            <Button size="toolbar" variant="ghost" onClick={() => actions.removeAsset(id)}>
              {t('investment.unwatch', 'Remove')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Portfolio({ model, input }: { model: InvestmentModel; input?: PortfolioInput | null }) {
  const t = useTranslate()
  const [route, setRoute] = useState<'record' | 'connect' | null>(null)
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
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && route) {
          event.stopPropagation()
          event.preventDefault()
          cancel()
        }
      }}
    >
      <PortfolioReadout input={input} model={model} target={target} />
      <div className="flex flex-wrap gap-2">
        {(['record', 'connect'] as const).map((key) => (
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
      {route && !session && (
        <SessionChoices sessions={model.sessions} choose={setTarget} cancel={cancel} />
      )}
      {route && session && (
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

function Knowledge({ model, view }: { model: InvestmentModel; view: KnowledgeView }) {
  const t = useTranslate()
  const { current, history, actions } = model
  const labels = viewLabels(t)
  const field = current?.[view]
  const citation: Citation = {
    sourceId: model.scope.owner,
    objectId: view,
    source: model.scope.title,
    object: view === 'custom' ? (current?.customName ?? labels.custom) : labels[view],
    revision: `v${history.length}`,
    location: t('investment.criteria', 'View definition'),
    excerpt: field?.text ?? ''
  }
  return (
    <section className="space-y-4">
      <h2 className="font-medium">
        {t('investment.criteria', 'View definition')} ·{' '}
        {t('investment.version', 'v{{number}}', { number: history.length })}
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
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'investment.knowledgeUnavailable',
              'Source records and search are unavailable. Edit the definition in Investment setup.'
            )}
          </p>
        </>
      ) : (
        <p>
          {t(
            'investment.viewDisabled',
            'This view is off. You can re-enable it in Investment setup.'
          )}
        </p>
      )}
      <Button variant="outline" size="sm" onClick={() => model.open('setup', labels.setup)}>
        {labels.setup}
      </Button>
    </section>
  )
}
