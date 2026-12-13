import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import type { InvestmentModel } from './investment-context'
import { viewLabels } from './investment-labels'
import type { Citation, KnowledgeView } from './investment-state'
import { PortfolioReadout } from './PortfolioReadout'
import { SavedPortfolio } from './SavedPortfolio'
import { PaperPortfolio, type PaperPane } from './PaperPortfolio'
import { PublishedGraph } from './knowledge-graph/PublishedGraph'
import { WorldEditor } from './world-editor/WorldEditor'
import { ChatDraft, Cite, SessionChoices } from './SessionChoices'
import { SamplePortfolioPreview, SampleWorldGraphCard } from './SampleWorkspacePreviews'
import { Pin } from 'lucide-react'

export function PortfolioSection({
  model,
  paper
}: {
  model: InvestmentModel
  paper?: PaperPane
}): React.JSX.Element {
  const t = useTranslate()
  const [route, setRoute] = useState<'record' | 'connect' | 'paper' | 'saved' | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const session = model.sessions.find((item) => item.id === target)
  const statement = model.workspace.statements.get(session?.id ?? '') ?? ''
  const cancel = () => {
    setRoute(null)
    setTarget(null)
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
        paper && model.scope.host === 'local' ? (
          <SavedPortfolio model={model} pane={paper} cancel={cancel} />
        ) : (
          <Button variant="ghost" size="sm" onClick={cancel}>
            {t('investment.close', 'Close')}
          </Button>
        )
      ) : (
        route !== 'paper' && (
          <>
            {model.workspace.sampleEnabled ? (
              <SamplePortfolioPreview workspaceTitle={model.scope.title} />
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <span>
                  {t(
                    'investment.samplePortfolioPrompt',
                    'Preview source provenance and ghost diffs locally with read-only sample holdings.'
                  )}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => model.actions.update({ sampleEnabled: true })}
                >
                  {t('investment.exploreReadOnlySample', 'Explore read-only sample')}
                </Button>
              </div>
            )}
            <PortfolioReadout model={model} target={target} />
          </>
        )
      )}
      <div className="flex flex-wrap gap-2">
        {paper && model.scope.host === 'local' && !route && (
          <Button type="button" size="sm" onClick={() => setRoute('saved')}>
            {t('investment.savedOpen', 'Open saved holdings')}
          </Button>
        )}
        {route !== 'saved' && paper && model.scope.host === 'local' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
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
      {route === 'paper' && !paper && (
        <Button variant="ghost" size="sm" onClick={cancel}>
          {t('investment.close', 'Close')}
        </Button>
      )}
      {route === 'paper' && paper && <PaperPortfolio pane={paper} model={model} cancel={cancel} />}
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

export function KnowledgeSection({
  model,
  view,
  paneTabId
}: {
  model: InvestmentModel
  view: KnowledgeView
  paneTabId?: string
}): React.JSX.Element {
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
      {view === 'world' &&
        (model.workspace.sampleEnabled ? (
          <SampleWorldGraphCard />
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span>
              {t(
                'investment.sampleWorldPrompt',
                'Preview rectangular hairline World entity cards and proposed edges locally.'
              )}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => model.actions.update({ sampleEnabled: true })}
            >
              {t('investment.loadSampleWorld', 'Load sample World graph')}
            </Button>
          </div>
        ))}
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

export function KnowledgeOverview({ model }: { model: InvestmentModel }): React.JSX.Element {
  const t = useTranslate()
  const labels = viewLabels(t)
  const { current, scope } = model
  return (
    <section className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4 text-xs">
        <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t('investment.knowledgeView.readOnly', 'Read-only knowledge excerpt')}
        </p>
        <h2 className="mt-1 text-sm font-medium text-foreground">
          {t('investment.knowledgeView.sampleHeading', 'Briefing.md · Lines 12–14')}
        </h2>
        <blockquote className="mt-2 border-l-2 border-border pl-3 text-foreground">
          {t(
            'investment.knowledgeView.sampleExcerpt',
            '“Optical engine qualification for HBM4 packaging lines accelerated into Q4 shipments; capacity constraints remain in substrate testing rather than laser yield.”'
          )}
        </blockquote>
        <p className="mt-2 font-mono text-2xs text-muted-foreground">
          {t(
            'investment.knowledgeView.sampleMeta',
            '{{title}} · Event 2026-10-19 · Published 2026-10-20',
            {
              title: scope.title
            }
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            model.openObject({ kind: 'world', objectId: 'world', label: labels.world }, 'focus', {
              kind: 'user'
            })
          }
        >
          {t('investment.knowledgeView.backToWorld', 'Back to World')}
        </Button>
        {current?.lens.enabled ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => model.open('lens', labels.lens)}
          >
            {labels.lens}
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => model.open('setup', labels.setup)}
        >
          {labels.setup}
        </Button>
      </div>
    </section>
  )
}
