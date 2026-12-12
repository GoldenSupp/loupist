import { useRef, useState } from 'react'
import { ChevronRight, MessagesSquare, PencilLine } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { ExternalSources } from './ExternalSources'
import { Input } from '../ui/input'
import { Textarea } from '../ui/textarea'
import { Badge } from '../ui/badge'
import { canReview, knowledgeViews, type Configuration, type Design } from './investment-state'
import type { InvestmentModel } from './investment-context'
import { viewLabels } from './investment-labels'
import { ChatDraft, SessionChoices, CitationText } from './SessionChoices'

function summary(t: Translate, configuration?: Configuration) {
  if (!configuration) {
    return t('investment.unconfigured', 'No knowledge views configured')
  }
  const labels = viewLabels(t)
  return (
    knowledgeViews
      .filter((key) => configuration[key].enabled)
      .map((key) => (key === 'custom' ? configuration.customName : labels[key]))
      .join(' · ') || t('investment.off', 'Knowledge views off')
  )
}

export function InvestmentSetup({ model }: { model: InvestmentModel }) {
  const t = useTranslate()
  const { workspace, actions, current, history, sessions } = model
  const selected = workspace.selected
  const draft = workspace.drafts.get(selected)
  const available = selected === null || sessions.some((session) => session.id === selected)
  const [picking, setPicking] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const begin = (id: string | null) => {
    if (id !== null && !model.canUseSession(id)) {
      return
    }
    setPicking(false)
    actions.begin(id)
  }
  if (workspace.editing && draft && available) {
    return <DesignEditor key={JSON.stringify(selected)} model={model} draft={draft} />
  }
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium">{summary(t, current)}</h2>
          {current && <Badge variant="compactOutline">v{history.length}</Badge>}
        </div>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.optional',
            'Choose what you want to revisit. You can use chat, watchlists and portfolio drafts without setting up knowledge views.'
          )}
        </p>
      </div>
      {current &&
        knowledgeViews.map(
          (view) =>
            current[view].enabled && (
              <div key={view}>
                <Button
                  size="inline"
                  variant="link-quiet"
                  onClick={() => model.open(view, viewLabels(t)[view])}
                >
                  {view === 'custom' ? current.customName : viewLabels(t)[view]}
                  <ChevronRight />
                </Button>
                <p className="whitespace-pre-wrap">{current[view].text}</p>
              </div>
            )
        )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          ref={trigger}
          aria-expanded={picking}
          onClick={() => setPicking(!picking)}
        >
          <MessagesSquare />
          {t('investment.guided', 'Design with an agent')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => begin(null)}>
          <PencilLine />
          {workspace.drafts.has(null)
            ? t('investment.resumeDirect', 'Resume direct edits')
            : t('investment.direct', 'Configure directly')}
        </Button>
      </div>
      {picking && (
        <SessionChoices
          sessions={sessions}
          choose={begin}
          cancel={() => {
            setPicking(false)
            trigger.current?.focus()
          }}
        />
      )}
      {!picking &&
        sessions
          .filter((session) => workspace.drafts.has(session.id))
          .map((session) => (
            <Button
              key={session.id}
              variant="ghost-inset"
              className="w-full justify-start"
              size="sm"
              onClick={() => begin(session.id)}
            >
              {t('investment.resume', 'Resume design')}{' '}
              <span className="truncate">{session.label}</span>
            </Button>
          ))}
      {!available && draft && (
        <p role="status">
          {t(
            'investment.closedSession',
            'Reopen the original conversation to continue this draft.'
          )}
        </p>
      )}
      <ExternalSources />
    </div>
  )
}

function DesignEditor({ model, draft }: { model: InvestmentModel; draft: Design }) {
  const t = useTranslate()
  const { workspace, actions, current, history, scope, sessions } = model
  const { proposal, review } = draft
  const id = workspace.selected
  const labels = viewLabels(t)
  const tips = {
    world: t(
      'investment.worldTip',
      'What should a record contain? How should records and their sources be linked?'
    ),
    lens: t(
      'investment.lensTip',
      'Which perspective matters to you? What evidence would change it?'
    ),
    custom: t(
      'investment.customTip',
      'Describe the fields, relationships and how you want to read them.'
    )
  }
  const session = sessions.find((item) => item.id === id)
  const stale = review && review.revision !== history.length
  const preview = () => actions.review(id)
  const edit = (patch: Partial<Configuration>) =>
    actions.edit(id, { proposal: { ...proposal, ...patch } })
  function defer() {
    actions.update({ editing: false })
    if (id) {
      model.returnTo(id)
    }
  }
  function back() {
    if (review) {
      actions.edit(id, {})
    } else {
      defer()
    }
  }
  return (
    <section
      className="space-y-5"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !isImeOwnedKeyboardEvent(event)) {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) {
            back()
          }
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 data-review-focus={review ? '' : undefined} tabIndex={-1} className="font-medium">
          {review
            ? t('investment.preview', 'Preview changes')
            : t('investment.design', 'Design investment views')}
        </h2>
        <Button size="toolbar" variant="ghost" onClick={defer}>
          {t('investment.later', 'Later')}
        </Button>
      </div>
      {session && (
        <div className="space-y-3 rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">{session.label}</div>
          {!review && (
            <>
              <label className="grid gap-2">
                {t('investment.purpose', 'What would you like to find again?')}
                <Textarea
                  value={draft.goal}
                  onChange={(event) => actions.edit(id, { goal: event.target.value })}
                />
              </label>
              <label className="grid gap-2">
                {t('investment.excerpt', 'Excerpt to share (optional)')}
                <Textarea
                  value={draft.excerpt}
                  onChange={(event) => actions.edit(id, { excerpt: event.target.value })}
                />
              </label>
            </>
          )}
          {review && (
            <p className="whitespace-pre-wrap">
              {[draft.goal, draft.excerpt].filter(Boolean).join('\n')}
            </p>
          )}
          {draft.references.map((ref) => (
            <div key={JSON.stringify(ref.citation)} className="space-y-1">
              <CitationText citation={ref.citation} />
              {!review && (
                <Button size="xs" variant="ghost" onClick={() => actions.remove(id, ref)}>
                  {t('investment.remove', 'Remove citation')}
                </Button>
              )}
            </div>
          ))}
          {!review &&
            [...workspace.grants.values()]
              .filter((grant) => grant.sessionId === id && !grant.signal.aborted)
              .map((grant) => (
                <div key={grant.id}>
                  <CitationText citation={grant.citation} />
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      actions.cite(session.id, { grantId: grant.id, citation: grant.citation })
                    }
                  >
                    {t('investment.include', 'Include in design')}
                  </Button>
                </div>
              ))}
          {!review && (
            <>
              <p className="text-xs text-muted-foreground">
                {t(
                  'investment.guidance',
                  'Preview the question and excerpt before adding them to your chat draft. Citations stay here. Enter the parts of the reply you want to keep below.'
                )}
              </p>
              {draft.goal.trim() && (
                <ChatDraft
                  model={model}
                  session={session}
                  text={[
                    t(
                      'investment.agentRequest',
                      'Help me design optional investment views. Ask about anything unclear, then suggest wording for what to record, how to link it or when to revisit my perspective. Do not save anything or connect to any sources.'
                    ),
                    draft.goal,
                    draft.excerpt
                  ]
                    .filter(Boolean)
                    .join('\n\n')}
                />
              )}
            </>
          )}
        </div>
      )}
      {review ? (
        <>
          <p>
            {scope.kind === 'bot'
              ? t('investment.botScope', 'Only {{name}}', { name: scope.title })
              : t('investment.projectScope', 'All workspaces of {{name}} on this host', {
                  name: scope.title
                })}
          </p>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'investment.reviewHelp',
              'Only the selected views and their wording will be applied. Questions, excerpts and citations stay in the original draft. No permissions change.'
            )}
          </p>
          {stale && (
            <p role="alert" className="text-destructive">
              {t(
                'investment.stale',
                'The configuration changed. Edit your proposal and review it against the latest version.'
              )}
            </p>
          )}
          <div className="grid gap-4 @lg:grid-cols-2">
            {[
              { role: 'current', config: current, version: history.length },
              { role: 'proposed', config: review.proposal, version: history.length + 1 }
            ].map(({ role, config, version }) => (
              <section key={role} className="min-w-0 space-y-3 rounded-lg border p-4">
                <h3 className="font-medium">
                  {role === 'proposed'
                    ? t('investment.proposed', 'Proposed')
                    : t('investment.current', 'Current')}{' '}
                  · {t('investment.version', 'v{{number}}', { number: version })}
                </h3>
                <p>{summary(t, config)}</p>
                {knowledgeViews.map((view) => (
                  <div key={view} className="space-y-1">
                    <div className="text-xs text-muted-foreground">
                      {labels[view]} ·{' '}
                      {config?.[view].enabled
                        ? t('investment.on', 'On')
                        : t('investment.disabled', 'Off')}
                    </div>
                    {config?.[view].enabled && (
                      <p className="whitespace-pre-wrap">{config[view].text}</p>
                    )}
                  </div>
                ))}
              </section>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={back}>
              {t('investment.edit', 'Edit proposal')}
            </Button>
            <Button size="sm" disabled={stale} onClick={() => actions.apply(id, draft)}>
              {t('investment.apply', 'Apply in this window')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <fieldset className="space-y-4">
            <legend className="mb-2 font-medium">
              {t('investment.choose', 'Knowledge views')}
            </legend>
            <p className="text-settings-detail text-muted-foreground">
              {t(
                'investment.offHelp',
                'Clear all choices to turn off knowledge views. Previous definitions stay available in this window.'
              )}
            </p>
            {knowledgeViews.map((view) => {
              const field = proposal[view]
              return (
                <div key={view} className="grid gap-2">
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={field.enabled}
                      onCheckedChange={(checked) =>
                        edit({ [view]: { ...field, enabled: checked === true } })
                      }
                    />
                    {labels[view]}
                  </label>
                  {field.enabled && (
                    <div className="grid gap-2 pl-6">
                      {view === 'custom' && (
                        <Input
                          required
                          aria-label={t('investment.name', 'View name')}
                          placeholder={t('investment.name', 'View name')}
                          value={proposal.customName}
                          onChange={(event) => edit({ customName: event.target.value })}
                        />
                      )}
                      <label className="grid gap-2 text-settings-detail">
                        {tips[view]}
                        <Textarea
                          value={field.text}
                          required={view === 'custom'}
                          onChange={(event) =>
                            edit({ [view]: { ...field, text: event.target.value } })
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              )
            })}
          </fieldset>
          <ExternalSources />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="ghost" onClick={() => actions.discard(id)}>
              {t('investment.discard', 'Discard draft')}
            </Button>
            <Button data-review-focus size="sm" disabled={!canReview(proposal)} onClick={preview}>
              {t('investment.preview', 'Preview changes')}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
